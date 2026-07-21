import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  Scissors, LayoutDashboard, CalendarDays, Users, Wallet, Plus, X,
  Check, Trash2, Pencil, MessageCircle, ChevronLeft, ChevronRight,
  TrendingUp, TrendingDown, Clock, Search, AlertCircle, BarChart3,
  Settings as SettingsIcon, Link2, ArrowLeft, PartyPopper, Lock,
  Gift, History, Repeat, Award, Cake
} from "lucide-react";
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  PieChart, Pie, Cell
} from "recharts";
import logoImg from "./assets/logo.jpeg";
import { db } from "./firebase";
import { doc, onSnapshot, setDoc } from "firebase/firestore";

// Todo o negócio guarda seus dados neste único documento do Firestore.
// Isso é o que faz o painel do dono e a página do cliente conversarem
// em tempo real, de qualquer aparelho.
const SHOP_DOC = doc(db, "barbearia", "dados");

/* ---------------------------------------------------------
   HELPERS
--------------------------------------------------------- */
const uid = () => Math.random().toString(36).slice(2, 10);
const todayStr = () => new Date().toISOString().slice(0, 10);
const fmtBRL = (n) =>
  (n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const fmtDateLabel = (d) => {
  const dt = new Date(d + "T00:00:00");
  return dt.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "short" });
};
const fmtDateFull = (d) => new Date(d + "T00:00:00").toLocaleDateString("pt-BR");
const addDays = (d, n) => {
  const dt = new Date(d + "T00:00:00");
  dt.setDate(dt.getDate() + n);
  return dt.toISOString().slice(0, 10);
};
const monthKey = (d) => d.slice(0, 7);
const waLink = (phone, msg) =>
  `https://wa.me/55${(phone || "").replace(/\D/g, "")}?text=${encodeURIComponent(msg)}`;
const timeToMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const minToTime = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

const CHART_COLORS = ["#C9A15A", "#6B8A6E", "#A3453F", "#C08A3E", "#8C7355", "#4A6B5C"];

const STATUS_META = {
  pendente: { label: "Pendente", color: "var(--c-amber)" },
  confirmado: { label: "Confirmado", color: "var(--c-sage)" },
  concluido: { label: "Concluído", color: "var(--c-brass)" },
  cancelado: { label: "Cancelado", color: "var(--c-crimson)" },
};

const CATEGORY_OPTIONS = {
  entrada: ["Serviço", "Produto vendido", "Outros"],
  saida: ["Aluguel", "Produtos/Insumos", "Contas", "Marketing", "Comissão", "Outros"],
};

const SEED_SETTINGS = { shopName: "Jhony Cort's", openTime: "09:00", closeTime: "19:00", slotMinutes: 30, loyaltyTarget: 10 };

const SEED = {
  settings: SEED_SETTINGS,
  services: [
    { id: uid(), name: "Corte Masculino", duration: 30, price: 40 },
    { id: uid(), name: "Barba", duration: 20, price: 25 },
    { id: uid(), name: "Corte + Barba", duration: 45, price: 60 },
    { id: uid(), name: "Sobrancelha", duration: 10, price: 15 },
  ],
  clients: [
    { id: uid(), name: "Carlos Eduardo", phone: "11988887777", notes: "Prefere corte na máquina 1", birthDate: "1990-07-24" },
    { id: uid(), name: "Rafael Souza", phone: "11977776666", notes: "", birthDate: "" },
    { id: uid(), name: "Bruno Lima", phone: "11966665555", notes: "Alérgico a alguns produtos de barba", birthDate: "1988-12-02" },
  ],
  appointments: [],
  transactions: [],
  blocks: [],
  recurringExpenses: [
    { id: uid(), description: "Aluguel do salão", amount: 800, category: "Aluguel", dayOfMonth: 5 },
    { id: uid(), description: "Produtos e insumos", amount: 150, category: "Produtos/Insumos", dayOfMonth: 10 },
  ],
};

function generateSlots(date, duration, dayAppointments, settings, dayBlocks = []) {
  const open = timeToMin(settings.openTime);
  const close = timeToMin(settings.closeTime);
  const step = settings.slotMinutes || 30;
  const busy = [
    ...dayAppointments.map((a) => [timeToMin(a.time), timeToMin(a.time) + a.duration]),
    ...dayBlocks.map((b) => [timeToMin(b.start), timeToMin(b.end)]),
  ];
  const slots = [];
  for (let t = open; t + duration <= close; t += step) {
    const overlap = busy.some(([bs, be]) => t < be && bs < t + duration);
    if (!overlap) slots.push(minToTime(t));
  }
  return slots;
}

function isBirthdayThisWeek(birthDate, today) {
  if (!birthDate) return false;
  const [, bm, bd] = birthDate.split("-").map(Number);
  for (let i = 0; i < 7; i++) {
    const d = addDays(today, i);
    const [, m, dd] = d.split("-").map(Number);
    if (m === bm && dd === bd) return i;
  }
  return false;
}

function ensureDefaults(parsed) {
  if (!parsed.settings) parsed.settings = SEED_SETTINGS;
  if (parsed.settings.loyaltyTarget == null) parsed.settings.loyaltyTarget = 10;
  if (!parsed.blocks) parsed.blocks = [];
  if (!parsed.recurringExpenses) parsed.recurringExpenses = [];
  parsed.clients = (parsed.clients || []).map((c) => ({ birthDate: "", ...c }));
  parsed.transactions = (parsed.transactions || []).map((t) => ({ category: t.type === "entrada" ? "Serviço" : "Outros", ...t }));
  return parsed;
}

/* ---------------------------------------------------------
   PERSISTENCE
--------------------------------------------------------- */
function useStore() {
  const [data, setData] = useState(null);
  const [ready, setReady] = useState(false);
  const [saveError, setSaveError] = useState(false);

  useEffect(() => {
    const unsub = onSnapshot(
      SHOP_DOC,
      async (snap) => {
        if (snap.exists()) {
          setData(ensureDefaults(snap.data()));
        } else {
          const s = JSON.parse(JSON.stringify(SEED));
          s.appointments = [
            { id: uid(), clientId: s.clients[0].id, serviceId: s.services[2].id, date: todayStr(), time: "09:00", status: "confirmado" },
            { id: uid(), clientId: s.clients[1].id, serviceId: s.services[0].id, date: todayStr(), time: "10:30", status: "pendente" },
            { id: uid(), clientId: s.clients[2].id, serviceId: s.services[1].id, date: addDays(todayStr(), 1), time: "14:00", status: "pendente" },
          ];
          await setDoc(SHOP_DOC, s);
          setData(s);
        }
        setReady(true);
      },
      (err) => {
        console.error("Erro ao conectar no Firebase:", err);
        setSaveError(true);
        setReady(true);
      }
    );
    return () => unsub();
  }, []);

  const persist = useCallback(async (next) => {
    setData(next);
    try {
      await setDoc(SHOP_DOC, next);
      setSaveError(false);
    } catch (e) {
      console.error("Erro ao salvar no Firebase:", e);
      setSaveError(true);
    }
  }, []);

  return { data, ready, persist, saveError };
}

/* ---------------------------------------------------------
   ROOT
--------------------------------------------------------- */
export default function App() {
  const { data, ready, persist, saveError } = useStore();
  const [view, setView] = useState("dashboard");
  const [mode, setMode] = useState("admin");

  if (!ready || !data) {
    return <Shell><div style={{ padding: 40, color: "var(--c-muted)" }}>Carregando sistema…</div></Shell>;
  }

  const mutate = (patch) => persist({ ...data, ...patch });

  if (mode === "public") {
    return <Shell><ClientBooking data={data} mutate={mutate} onExit={() => setMode("admin")} /></Shell>;
  }

  const NAV = [
    { id: "dashboard", label: "Painel", icon: LayoutDashboard },
    { id: "agenda", label: "Agenda", icon: CalendarDays },
    { id: "clientes", label: "Clientes", icon: Users },
    { id: "servicos", label: "Serviços", icon: Scissors },
    { id: "financeiro", label: "Financeiro", icon: Wallet },
    { id: "relatorios", label: "Relatórios", icon: BarChart3 },
    { id: "ajustes", label: "Ajustes", icon: SettingsIcon },
  ];

  return (
    <Shell>
      <div className="app-grid">
        <aside className="sidebar">
          <div className="brand">
            <img className="brand-mark" src={logoImg} alt={data.settings.shopName} />
            <div>
              <div className="brand-name">{data.settings.shopName}</div>
              <div className="brand-tag">gestão de barbearia</div>
            </div>
          </div>
          <nav className="nav">
            {NAV.map((n) => {
              const Icon = n.icon;
              return (
                <button key={n.id} className={"nav-item" + (view === n.id ? " active" : "")} onClick={() => setView(n.id)}>
                  <Icon size={17} strokeWidth={2} /><span>{n.label}</span>
                </button>
              );
            })}
          </nav>
          <button className="nav-item public-link" onClick={() => setMode("public")}>
            <Link2 size={17} strokeWidth={2} /><span>Página do cliente</span>
          </button>
          {saveError && (
            <div className="save-warn"><AlertCircle size={14} /><span>Não conectou no Firebase. Confira as chaves em src/firebase.js.</span></div>
          )}
          <div className="overtech-sig">sistema desenvolvido por <strong>Overtech</strong></div>
        </aside>

        <main className="main">
          {view === "dashboard" && <Dashboard data={data} setView={setView} />}
          {view === "agenda" && <Agenda data={data} mutate={mutate} />}
          {view === "clientes" && <Clientes data={data} mutate={mutate} />}
          {view === "servicos" && <Servicos data={data} mutate={mutate} />}
          {view === "financeiro" && <Financeiro data={data} mutate={mutate} />}
          {view === "relatorios" && <Relatorios data={data} />}
          {view === "ajustes" && <Ajustes data={data} mutate={mutate} onOpenPublic={() => setMode("public")} />}
        </main>
      </div>
    </Shell>
  );
}

function Shell({ children }) {
  return <div className="barb-root"><style>{CSS}</style>{children}</div>;
}

/* ---------------------------------------------------------
   DASHBOARD
--------------------------------------------------------- */
function Dashboard({ data, setView }) {
  const today = todayStr();
  const todays = data.appointments.filter((a) => a.date === today && a.status !== "cancelado").sort((a, b) => a.time.localeCompare(b.time));
  const clientById = Object.fromEntries(data.clients.map((c) => [c.id, c]));
  const serviceById = Object.fromEntries(data.services.map((s) => [s.id, s]));
  const faturamentoHoje = data.transactions.filter((t) => t.date === today && t.type === "entrada").reduce((s, t) => s + t.amount, 0);
  const concluidosHoje = todays.filter((a) => a.status === "concluido").length;
  const next = todays.find((a) => a.status !== "concluido");

  const birthdays = data.clients
    .map((c) => ({ c, inDays: isBirthdayThisWeek(c.birthDate, today) }))
    .filter((x) => x.inDays !== false)
    .sort((a, b) => a.inDays - b.inDays);

  return (
    <div className="view">
      <ViewHeader title="Painel" subtitle={fmtDateLabel(today)} />

      <div className="stat-grid">
        <StatCard icon={Wallet} label="Faturamento hoje" value={fmtBRL(faturamentoHoje)} accent="sage" />
        <StatCard icon={CalendarDays} label="Agendamentos hoje" value={todays.length} accent="brass" />
        <StatCard icon={Check} label="Atendimentos concluídos" value={concluidosHoje} accent="sage" />
        <StatCard icon={Users} label="Clientes cadastrados" value={data.clients.length} accent="brass" />
      </div>

      <div className="dash-cols">
        <div className="panel">
          <div className="panel-title">Próximo da fila</div>
          {next ? (
            <TicketCard appt={next} client={clientById[next.clientId]} service={serviceById[next.serviceId]} compact />
          ) : <EmptyState text="Nenhum atendimento pendente hoje." />}
        </div>
        <div className="panel">
          <div className="panel-title">Agenda de hoje</div>
          {todays.length === 0 ? (
            <EmptyState text="Sem agendamentos para hoje." action={() => setView("agenda")} actionLabel="Ir para agenda" />
          ) : (
            <div className="mini-list">
              {todays.map((a) => (
                <div key={a.id} className="mini-row">
                  <span className="mini-time">{a.time}</span>
                  <span className="mini-name">{clientById[a.clientId]?.name}</span>
                  <span className="mini-service">{serviceById[a.serviceId]?.name}</span>
                  <StatusPill status={a.status} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {birthdays.length > 0 && (
        <div className="panel">
          <div className="panel-title"><Cake size={14} style={{ verticalAlign: "-2px", marginRight: 4 }} />Aniversariantes da semana</div>
          <div className="mini-list">
            {birthdays.map(({ c, inDays }) => (
              <div key={c.id} className="mini-row" style={{ gridTemplateColumns: "1fr auto" }}>
                <span className="mini-name">{c.name}</span>
                <span className="mini-service">{inDays === 0 ? "hoje!" : `em ${inDays} dia(s)`}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({ icon: Icon, label, value, accent }) {
  return (
    <div className={"stat-card accent-" + accent}>
      <Icon size={18} strokeWidth={2} />
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

/* ---------------------------------------------------------
   AGENDA
--------------------------------------------------------- */
function Agenda({ data, mutate }) {
  const [date, setDate] = useState(todayStr());
  const [modal, setModal] = useState(null);
  const [blockModal, setBlockModal] = useState(false);

  const clientById = Object.fromEntries(data.clients.map((c) => [c.id, c]));
  const serviceById = Object.fromEntries(data.services.map((s) => [s.id, s]));
  const dayAppts = data.appointments.filter((a) => a.date === date).sort((a, b) => a.time.localeCompare(b.time));
  const dayBlocks = data.blocks.filter((b) => b.date === date).sort((a, b) => a.start.localeCompare(b.start));

  const saveAppt = (appt) => {
    const exists = data.appointments.some((a) => a.id === appt.id);
    const appointments = exists ? data.appointments.map((a) => (a.id === appt.id ? appt : a)) : [...data.appointments, appt];
    mutate({ appointments });
    setModal(null);
  };
  const removeAppt = (id) => mutate({ appointments: data.appointments.filter((a) => a.id !== id) });

  const setStatus = (appt, status) => {
    let transactions = data.transactions;
    if (status === "concluido" && appt.status !== "concluido") {
      const svc = serviceById[appt.serviceId];
      const already = transactions.some((t) => t.appointmentId === appt.id);
      if (svc && !already) {
        transactions = [...transactions, {
          id: uid(), type: "entrada", category: "Serviço",
          description: `${svc.name} — ${clientById[appt.clientId]?.name || "cliente"}`,
          amount: svc.price, date: appt.date, appointmentId: appt.id,
        }];
      }
    }
    const appointments = data.appointments.map((a) => (a.id === appt.id ? { ...a, status } : a));
    mutate({ appointments, transactions });
  };

  const saveBlock = (block) => { mutate({ blocks: [...data.blocks, block] }); setBlockModal(false); };
  const removeBlock = (id) => mutate({ blocks: data.blocks.filter((b) => b.id !== id) });

  return (
    <div className="view">
      <ViewHeader title="Agenda" subtitle={`${dayAppts.length} agendamento(s) · ${dayBlocks.length} bloqueio(s)`} />

      <div className="date-nav">
        <button className="icon-btn" onClick={() => setDate(addDays(date, -1))}><ChevronLeft size={18} /></button>
        <div className="date-label">{fmtDateLabel(date)}</div>
        <button className="icon-btn" onClick={() => setDate(addDays(date, 1))}><ChevronRight size={18} /></button>
        <button className="link-btn" onClick={() => setDate(todayStr())}>hoje</button>
        <div className="spacer" />
        <button className="btn-ghost" onClick={() => setBlockModal(true)}><Lock size={15} /> Bloquear horário</button>
        <button className="btn-primary" onClick={() => setModal({ appt: null })}><Plus size={16} /> Novo agendamento</button>
      </div>

      {dayBlocks.length > 0 && (
        <div className="block-list">
          {dayBlocks.map((b) => (
            <div key={b.id} className="block-row">
              <Lock size={13} /> <span>{b.start}–{b.end}</span> <span className="cell-muted">{b.reason || "Bloqueado"}</span>
              <button className="icon-btn sm" onClick={() => removeBlock(b.id)}><Trash2 size={13} /></button>
            </div>
          ))}
        </div>
      )}

      {dayAppts.length === 0 ? (
        <EmptyState text="Nada marcado para este dia." />
      ) : (
        <div className="ticket-grid">
          {dayAppts.map((a) => (
            <TicketCard key={a.id} appt={a} client={clientById[a.clientId]} service={serviceById[a.serviceId]}
              onEdit={() => setModal({ appt: a })} onDelete={() => removeAppt(a.id)} onStatus={(s) => setStatus(a, s)} />
          ))}
        </div>
      )}

      {modal && (
        <AppointmentModal initial={modal.appt} date={date} clients={data.clients} services={data.services}
          onClose={() => setModal(null)} onSave={saveAppt} />
      )}
      {blockModal && <BlockModal date={date} onClose={() => setBlockModal(false)} onSave={saveBlock} />}
    </div>
  );
}

function BlockModal({ date, onClose, onSave }) {
  const [start, setStart] = useState("12:00");
  const [end, setEnd] = useState("13:00");
  const [reason, setReason] = useState("Almoço");

  const submit = (e) => {
    e.preventDefault();
    if (!start || !end || end <= start) return;
    onSave({ id: uid(), date, start, end, reason: reason.trim() });
  };

  return (
    <Modal onClose={onClose} title="Bloquear horário">
      <form className="form" onSubmit={submit}>
        <label>Início</label>
        <input type="time" value={start} onChange={(e) => setStart(e.target.value)} required />
        <label>Fim</label>
        <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} required />
        <label>Motivo</label>
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Almoço, folga, compromisso…" />
        <div className="form-actions">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn-primary">Bloquear</button>
        </div>
      </form>
    </Modal>
  );
}

function TicketCard({ appt, client, service, onEdit, onDelete, onStatus, compact }) {
  const meta = STATUS_META[appt.status] || STATUS_META.pendente;
  const msg = `Olá ${client?.name || ""}! Confirmando seu horário na barbearia às ${appt.time} para ${service?.name || "atendimento"}. Podemos manter esse horário?`;
  return (
    <div className="ticket">
      <div className="ticket-punch" />
      <div className="ticket-body">
        <div className="ticket-top">
          <span className="ticket-time"><Clock size={13} /> {appt.time}</span>
          <StatusPill status={appt.status} />
        </div>
        <div className="ticket-client">{client?.name || "Cliente removido"}</div>
        <div className="ticket-service">{service?.name || "Serviço removido"} · {fmtBRL(service?.price)}</div>
        {!compact && (
          <div className="ticket-actions">
            <a className="chip chip-wa" href={waLink(client?.phone, msg)} target="_blank" rel="noreferrer"><MessageCircle size={13} /> WhatsApp</a>
            {appt.status !== "concluido" && <button className="chip chip-ok" onClick={() => onStatus("concluido")}><Check size={13} /> Concluir</button>}
            {appt.status === "pendente" && <button className="chip" onClick={() => onStatus("confirmado")}>Confirmar</button>}
            {appt.status !== "cancelado" && <button className="chip chip-danger" onClick={() => onStatus("cancelado")}>Cancelar</button>}
            <button className="icon-btn sm" onClick={onEdit}><Pencil size={13} /></button>
            <button className="icon-btn sm" onClick={onDelete}><Trash2 size={13} /></button>
          </div>
        )}
      </div>
      <div className="ticket-stub" style={{ background: meta.color }} />
    </div>
  );
}

function AppointmentModal({ initial, date, clients, services, onClose, onSave }) {
  const [clientId, setClientId] = useState(initial?.clientId || clients[0]?.id || "");
  const [serviceId, setServiceId] = useState(initial?.serviceId || services[0]?.id || "");
  const [time, setTime] = useState(initial?.time || "09:00");
  const [status, setStatus] = useState(initial?.status || "pendente");

  const submit = (e) => {
    e.preventDefault();
    if (!clientId || !serviceId || !time) return;
    onSave({ id: initial?.id || uid(), clientId, serviceId, date, time, status });
  };

  return (
    <Modal onClose={onClose} title={initial ? "Editar agendamento" : "Novo agendamento"}>
      <form className="form" onSubmit={submit}>
        <label>Cliente</label>
        <select value={clientId} onChange={(e) => setClientId(e.target.value)}>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <label>Serviço</label>
        <select value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
          {services.map((s) => <option key={s.id} value={s.id}>{s.name} — {fmtBRL(s.price)}</option>)}
        </select>
        <label>Horário</label>
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
        <label>Status</label>
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          {Object.keys(STATUS_META).map((k) => <option key={k} value={k}>{STATUS_META[k].label}</option>)}
        </select>
        <div className="form-actions">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn-primary">Salvar</button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------------------------------------------------
   CLIENTES
--------------------------------------------------------- */
function Clientes({ data, mutate }) {
  const [modal, setModal] = useState(null);
  const [historyClient, setHistoryClient] = useState(null);
  const [q, setQ] = useState("");

  const visits = useMemo(() => {
    const m = {};
    data.appointments.forEach((a) => { if (a.status === "concluido") m[a.clientId] = (m[a.clientId] || 0) + 1; });
    return m;
  }, [data.appointments]);

  const filtered = data.clients.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()));

  const save = (c) => {
    const exists = data.clients.some((x) => x.id === c.id);
    const clients = exists ? data.clients.map((x) => (x.id === c.id ? c : x)) : [...data.clients, c];
    mutate({ clients });
    setModal(null);
  };
  const remove = (id) => mutate({ clients: data.clients.filter((c) => c.id !== id) });

  return (
    <div className="view">
      <ViewHeader title="Clientes" subtitle={`${data.clients.length} cadastrado(s)`} />
      <div className="toolbar">
        <div className="search"><Search size={15} /><input placeholder="Buscar cliente…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="spacer" />
        <button className="btn-primary" onClick={() => setModal({})}><Plus size={16} /> Novo cliente</button>
      </div>

      <div className="table">
        <div className="table-head"><span>Nome</span><span>Telefone</span><span>Atendimentos</span><span>Aniversário</span><span></span></div>
        {filtered.length === 0 && <EmptyState text="Nenhum cliente encontrado." />}
        {filtered.map((c) => (
          <div className="table-row" key={c.id}>
            <span className="cell-strong">{c.name}</span>
            <span>{c.phone || "—"}</span>
            <span>{visits[c.id] || 0}</span>
            <span className="cell-muted">{c.birthDate ? c.birthDate.slice(8, 10) + "/" + c.birthDate.slice(5, 7) : "—"}</span>
            <span className="row-actions">
              <button className="icon-btn sm" onClick={() => setHistoryClient(c)}><History size={13} /></button>
              <button className="icon-btn sm" onClick={() => setModal({ client: c })}><Pencil size={13} /></button>
              <button className="icon-btn sm" onClick={() => remove(c.id)}><Trash2 size={13} /></button>
            </span>
          </div>
        ))}
      </div>

      {modal && <ClientModal initial={modal.client} onClose={() => setModal(null)} onSave={save} />}
      {historyClient && (
        <ClientHistoryModal client={historyClient} data={data} onClose={() => setHistoryClient(null)} />
      )}
    </div>
  );
}

function ClientModal({ initial, onClose, onSave }) {
  const [name, setName] = useState(initial?.name || "");
  const [phone, setPhone] = useState(initial?.phone || "");
  const [birthDate, setBirthDate] = useState(initial?.birthDate || "");
  const [notes, setNotes] = useState(initial?.notes || "");

  const submit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({ id: initial?.id || uid(), name: name.trim(), phone: phone.trim(), birthDate, notes: notes.trim() });
  };

  return (
    <Modal onClose={onClose} title={initial ? "Editar cliente" : "Novo cliente"}>
      <form className="form" onSubmit={submit}>
        <label>Nome</label>
        <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
        <label>WhatsApp (DDD + número, só dígitos)</label>
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="11999998888" />
        <label>Data de nascimento</label>
        <input type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} />
        <label>Observações</label>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
        <div className="form-actions">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn-primary">Salvar</button>
        </div>
      </form>
    </Modal>
  );
}

function ClientHistoryModal({ client, data, onClose }) {
  const serviceById = Object.fromEntries(data.services.map((s) => [s.id, s]));
  const history = data.appointments
    .filter((a) => a.clientId === client.id)
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  const target = data.settings.loyaltyTarget || 10;
  const completedCount = history.filter((a) => a.status === "concluido").length;
  const progress = completedCount % target;
  const missing = target - progress;

  return (
    <Modal onClose={onClose} title={client.name}>
      <div className="loyalty-box">
        <Award size={16} />
        <div>
          <div className="loyalty-text">{completedCount} atendimento(s) concluído(s) no total</div>
          <div className="loyalty-bar"><div className="loyalty-fill" style={{ width: `${(progress / target) * 100}%` }} /></div>
          <div className="loyalty-text">{progress === 0 && completedCount > 0 ? "Cliente completou um ciclo — considere um brinde!" : `Faltam ${missing} atendimento(s) para o brinde de fidelidade`}</div>
        </div>
      </div>
      <div className="step-label" style={{ marginTop: 14 }}>Histórico de atendimentos</div>
      {history.length === 0 ? (
        <EmptyState text="Nenhum agendamento ainda." />
      ) : (
        <div className="mini-list" style={{ maxHeight: 260, overflowY: "auto" }}>
          {history.map((a) => (
            <div key={a.id} className="mini-row" style={{ gridTemplateColumns: "70px 1fr auto" }}>
              <span className="mini-time">{fmtDateFull(a.date)}</span>
              <span className="mini-name">{serviceById[a.serviceId]?.name || "—"}</span>
              <StatusPill status={a.status} />
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

/* ---------------------------------------------------------
   SERVIÇOS
--------------------------------------------------------- */
function Servicos({ data, mutate }) {
  const [modal, setModal] = useState(null);

  const save = (s) => {
    const exists = data.services.some((x) => x.id === s.id);
    const services = exists ? data.services.map((x) => (x.id === s.id ? s : x)) : [...data.services, s];
    mutate({ services });
    setModal(null);
  };
  const remove = (id) => mutate({ services: data.services.filter((s) => s.id !== id) });

  return (
    <div className="view">
      <ViewHeader title="Serviços" subtitle={`${data.services.length} cadastrado(s)`} />
      <div className="toolbar"><div className="spacer" /><button className="btn-primary" onClick={() => setModal({})}><Plus size={16} /> Novo serviço</button></div>
      <div className="service-grid">
        {data.services.map((s) => (
          <div className="service-card" key={s.id}>
            <div className="service-name">{s.name}</div>
            <div className="service-meta">{s.duration} min · {fmtBRL(s.price)}</div>
            <div className="row-actions">
              <button className="icon-btn sm" onClick={() => setModal({ service: s })}><Pencil size={13} /></button>
              <button className="icon-btn sm" onClick={() => remove(s.id)}><Trash2 size={13} /></button>
            </div>
          </div>
        ))}
        {data.services.length === 0 && <EmptyState text="Nenhum serviço cadastrado." />}
      </div>
      {modal && <ServiceModal initial={modal.service} onClose={() => setModal(null)} onSave={save} />}
    </div>
  );
}

function ServiceModal({ initial, onClose, onSave }) {
  const [name, setName] = useState(initial?.name || "");
  const [duration, setDuration] = useState(initial?.duration || 30);
  const [price, setPrice] = useState(initial?.price || 0);

  const submit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({ id: initial?.id || uid(), name: name.trim(), duration: Number(duration), price: Number(price) });
  };

  return (
    <Modal onClose={onClose} title={initial ? "Editar serviço" : "Novo serviço"}>
      <form className="form" onSubmit={submit}>
        <label>Nome</label>
        <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
        <label>Duração (minutos)</label>
        <input type="number" min="5" step="5" value={duration} onChange={(e) => setDuration(e.target.value)} />
        <label>Preço (R$)</label>
        <input type="number" min="0" step="0.5" value={price} onChange={(e) => setPrice(e.target.value)} />
        <div className="form-actions">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn-primary">Salvar</button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------------------------------------------------
   FINANCEIRO / MINI DRE
--------------------------------------------------------- */
function Financeiro({ data, mutate }) {
  const [month, setMonth] = useState(monthKey(todayStr()));
  const [modal, setModal] = useState(null);
  const [recModal, setRecModal] = useState(null);
  const [showRecurring, setShowRecurring] = useState(false);

  const monthTx = data.transactions.filter((t) => monthKey(t.date) === month);
  const entradas = monthTx.filter((t) => t.type === "entrada").reduce((s, t) => s + t.amount, 0);
  const saidas = monthTx.filter((t) => t.type === "saida").reduce((s, t) => s + t.amount, 0);
  const resultado = entradas - saidas;

  const despesasPorCategoria = useMemo(() => {
    const m = {};
    monthTx.filter((t) => t.type === "saida").forEach((t) => { m[t.category || "Outros"] = (m[t.category || "Outros"] || 0) + t.amount; });
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [monthTx]);

  const pendingRecurring = data.recurringExpenses.filter(
    (r) => !data.transactions.some((t) => t.recurringId === r.id && monthKey(t.date) === month)
  );

  const save = (t) => { mutate({ transactions: [...data.transactions, t] }); setModal(null); };
  const remove = (id) => mutate({ transactions: data.transactions.filter((t) => t.id !== id) });

  const shiftMonth = (delta) => {
    const [y, m] = month.split("-").map(Number);
    const dt = new Date(y, m - 1 + delta, 1);
    setMonth(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`);
  };

  const generateRecurring = () => {
    const [y, m] = month.split("-").map(Number);
    const newTx = pendingRecurring.map((r) => ({
      id: uid(), type: "saida", category: r.category, description: r.description, amount: r.amount,
      date: `${y}-${String(m).padStart(2, "0")}-${String(Math.min(r.dayOfMonth, 28)).padStart(2, "0")}`,
      recurringId: r.id,
    }));
    mutate({ transactions: [...data.transactions, ...newTx] });
  };

  const saveRecurring = (r) => {
    const exists = data.recurringExpenses.some((x) => x.id === r.id);
    const recurringExpenses = exists ? data.recurringExpenses.map((x) => (x.id === r.id ? r : x)) : [...data.recurringExpenses, r];
    mutate({ recurringExpenses });
    setRecModal(null);
  };
  const removeRecurring = (id) => mutate({ recurringExpenses: data.recurringExpenses.filter((r) => r.id !== id) });

  return (
    <div className="view">
      <ViewHeader title="Financeiro" subtitle="Entradas, saídas e mini DRE" />

      <div className="date-nav">
        <button className="icon-btn" onClick={() => shiftMonth(-1)}><ChevronLeft size={18} /></button>
        <div className="date-label">{new Date(month + "-02").toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</div>
        <button className="icon-btn" onClick={() => shiftMonth(1)}><ChevronRight size={18} /></button>
        <div className="spacer" />
        <button className="btn-ghost" onClick={() => setShowRecurring(!showRecurring)}><Repeat size={15} /> Despesas fixas</button>
        <button className="btn-primary" onClick={() => setModal({})}><Plus size={16} /> Novo lançamento</button>
      </div>

      {pendingRecurring.length > 0 && (
        <div className="recurring-alert">
          <AlertCircle size={15} />
          <span>{pendingRecurring.length} despesa(s) fixa(s) ainda não lançada(s) neste mês.</span>
          <button className="chip chip-ok" onClick={generateRecurring}>Gerar lançamentos do mês</button>
        </div>
      )}

      {showRecurring && (
        <div className="panel">
          <div className="panel-title">Despesas fixas recorrentes</div>
          <div className="mini-list">
            {data.recurringExpenses.map((r) => (
              <div key={r.id} className="mini-row" style={{ gridTemplateColumns: "1fr auto auto auto" }}>
                <span className="mini-name">{r.description}</span>
                <span className="mini-service">dia {r.dayOfMonth}</span>
                <span className="mini-time">{fmtBRL(r.amount)}</span>
                <span className="row-actions">
                  <button className="icon-btn sm" onClick={() => setRecModal({ recurring: r })}><Pencil size={13} /></button>
                  <button className="icon-btn sm" onClick={() => removeRecurring(r.id)}><Trash2 size={13} /></button>
                </span>
              </div>
            ))}
          </div>
          <div className="form-actions" style={{ justifyContent: "flex-start", marginTop: 10 }}>
            <button className="btn-ghost" onClick={() => setRecModal({})}><Plus size={14} /> Nova despesa fixa</button>
          </div>
        </div>
      )}

      <div className="dre">
        <div className="dre-row"><span>Receita bruta (entradas)</span><span className="dre-pos">{fmtBRL(entradas)}</span></div>
        <div className="dre-row"><span>(–) Despesas (saídas)</span><span className="dre-neg">{fmtBRL(saidas)}</span></div>
        <div className="dre-row dre-total"><span>Resultado líquido</span><span className={resultado >= 0 ? "dre-pos" : "dre-neg"}>{fmtBRL(resultado)}</span></div>
      </div>

      {despesasPorCategoria.length > 0 && (
        <div className="panel">
          <div className="panel-title">Despesas por categoria</div>
          <div className="mini-list">
            {despesasPorCategoria.map(([cat, val]) => (
              <div key={cat} className="mini-row" style={{ gridTemplateColumns: "1fr auto" }}>
                <span className="mini-name">{cat}</span><span className="mini-time">{fmtBRL(val)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="table">
        <div className="table-head"><span>Data</span><span>Descrição</span><span>Categoria</span><span>Valor</span><span></span></div>
        {monthTx.length === 0 && <EmptyState text="Nenhum lançamento neste mês." />}
        {[...monthTx].sort((a, b) => b.date.localeCompare(a.date)).map((t) => (
          <div className="table-row" key={t.id}>
            <span>{fmtDateFull(t.date)}</span>
            <span className="cell-strong">{t.description}</span>
            <span>
              {t.type === "entrada"
                ? <span className="tag tag-sage"><TrendingUp size={12} /> {t.category || "Serviço"}</span>
                : <span className="tag tag-crimson"><TrendingDown size={12} /> {t.category || "Outros"}</span>}
            </span>
            <span>{fmtBRL(t.amount)}</span>
            <span className="row-actions"><button className="icon-btn sm" onClick={() => remove(t.id)}><Trash2 size={13} /></button></span>
          </div>
        ))}
      </div>

      {modal && <TransactionModal onClose={() => setModal(null)} onSave={save} />}
      {recModal && <RecurringModal initial={recModal.recurring} onClose={() => setRecModal(null)} onSave={saveRecurring} />}
    </div>
  );
}

function TransactionModal({ onClose, onSave }) {
  const [type, setType] = useState("entrada");
  const [category, setCategory] = useState(CATEGORY_OPTIONS.entrada[0]);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayStr());

  const changeType = (t) => { setType(t); setCategory(CATEGORY_OPTIONS[t][0]); };

  const submit = (e) => {
    e.preventDefault();
    if (!description.trim() || !amount) return;
    onSave({ id: uid(), type, category, description: description.trim(), amount: Number(amount), date });
  };

  return (
    <Modal onClose={onClose} title="Novo lançamento">
      <form className="form" onSubmit={submit}>
        <label>Tipo</label>
        <select value={type} onChange={(e) => changeType(e.target.value)}>
          <option value="entrada">Entrada</option>
          <option value="saida">Saída</option>
        </select>
        <label>Categoria</label>
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          {CATEGORY_OPTIONS[type].map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <label>Descrição</label>
        <input value={description} onChange={(e) => setDescription(e.target.value)} required autoFocus />
        <label>Valor (R$)</label>
        <input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        <label>Data</label>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        <div className="form-actions">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn-primary">Salvar</button>
        </div>
      </form>
    </Modal>
  );
}

function RecurringModal({ initial, onClose, onSave }) {
  const [description, setDescription] = useState(initial?.description || "");
  const [amount, setAmount] = useState(initial?.amount || "");
  const [category, setCategory] = useState(initial?.category || CATEGORY_OPTIONS.saida[0]);
  const [dayOfMonth, setDayOfMonth] = useState(initial?.dayOfMonth || 5);

  const submit = (e) => {
    e.preventDefault();
    if (!description.trim() || !amount) return;
    onSave({ id: initial?.id || uid(), description: description.trim(), amount: Number(amount), category, dayOfMonth: Number(dayOfMonth) });
  };

  return (
    <Modal onClose={onClose} title={initial ? "Editar despesa fixa" : "Nova despesa fixa"}>
      <form className="form" onSubmit={submit}>
        <label>Descrição</label>
        <input value={description} onChange={(e) => setDescription(e.target.value)} required autoFocus />
        <label>Categoria</label>
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          {CATEGORY_OPTIONS.saida.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <label>Valor (R$)</label>
        <input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        <label>Dia do mês em que vence</label>
        <input type="number" min="1" max="28" value={dayOfMonth} onChange={(e) => setDayOfMonth(e.target.value)} />
        <div className="form-actions">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn-primary">Salvar</button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------------------------------------------------
   RELATÓRIOS
--------------------------------------------------------- */
function Relatorios({ data }) {
  const serviceById = Object.fromEntries(data.services.map((s) => [s.id, s]));
  const clientById = Object.fromEntries(data.clients.map((c) => [c.id, c]));

  const months = useMemo(() => {
    const arr = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
      arr.push(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`);
    }
    return arr;
  }, []);

  const revenueByMonth = months.map((mk) => {
    const entradas = data.transactions.filter((t) => monthKey(t.date) === mk && t.type === "entrada").reduce((s, t) => s + t.amount, 0);
    const saidas = data.transactions.filter((t) => monthKey(t.date) === mk && t.type === "saida").reduce((s, t) => s + t.amount, 0);
    const [y, m] = mk.split("-");
    return { mes: new Date(y, m - 1, 1).toLocaleDateString("pt-BR", { month: "short" }), Receita: entradas, Despesa: saidas };
  });

  const currentMonth = monthKey(todayStr());
  const completedThisMonth = data.appointments.filter((a) => a.status === "concluido" && monthKey(a.date) === currentMonth);

  const serviceCounts = {};
  completedThisMonth.forEach((a) => { const name = serviceById[a.serviceId]?.name || "Outro"; serviceCounts[name] = (serviceCounts[name] || 0) + 1; });
  const pieData = Object.entries(serviceCounts).map(([name, value]) => ({ name, value }));

  const entradasMes = data.transactions.filter((t) => monthKey(t.date) === currentMonth && t.type === "entrada").reduce((s, t) => s + t.amount, 0);
  const ticketMedio = completedThisMonth.length ? entradasMes / completedThisMonth.length : 0;

  const clientCounts = {};
  data.appointments.filter((a) => a.status === "concluido").forEach((a) => { clientCounts[a.clientId] = (clientCounts[a.clientId] || 0) + 1; });
  const topClients = Object.entries(clientCounts).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, count]) => ({ name: clientById[id]?.name || "Cliente removido", count }));

  return (
    <div className="view">
      <ViewHeader title="Relatórios" subtitle="Visão dos últimos 6 meses" />
      <div className="stat-grid">
        <StatCard icon={Wallet} label="Faturamento do mês" value={fmtBRL(entradasMes)} accent="sage" />
        <StatCard icon={Check} label="Atendimentos no mês" value={completedThisMonth.length} accent="brass" />
        <StatCard icon={TrendingUp} label="Ticket médio" value={fmtBRL(ticketMedio)} accent="sage" />
        <StatCard icon={Users} label="Clientes ativos" value={Object.keys(clientCounts).length} accent="brass" />
      </div>

      <div className="dash-cols">
        <div className="panel">
          <div className="panel-title">Receita x Despesa — últimos 6 meses</div>
          <div style={{ width: "100%", height: 220 }}>
            <ResponsiveContainer>
              <BarChart data={revenueByMonth} margin={{ top: 5, right: 5, left: -15, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#3A3226" />
                <XAxis dataKey="mes" stroke="#9C9484" fontSize={11} />
                <YAxis stroke="#9C9484" fontSize={11} />
                <Tooltip contentStyle={{ background: "#2A2419", border: "1px solid #3A3226", fontSize: 12, color: "#F4EEE0" }} formatter={(v) => fmtBRL(v)} />
                <Bar dataKey="Receita" fill="#6B8A6E" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Despesa" fill="#A3453F" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="panel">
          <div className="panel-title">Serviços mais feitos no mês</div>
          {pieData.length === 0 ? <EmptyState text="Nenhum atendimento concluído este mês ainda." /> : (
            <div style={{ width: "100%", height: 220 }}>
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={75} label={(e) => e.name}>
                    {pieData.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                  </Pie>
                  <Tooltip contentStyle={{ background: "#2A2419", border: "1px solid #3A3226", fontSize: 12, color: "#F4EEE0" }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      <div className="panel">
        <div className="panel-title">Clientes mais frequentes</div>
        {topClients.length === 0 ? <EmptyState text="Sem atendimentos concluídos ainda." /> : (
          <div className="mini-list">
            {topClients.map((c, i) => (
              <div key={i} className="mini-row" style={{ gridTemplateColumns: "30px 1fr auto" }}>
                <span className="mini-time">#{i + 1}</span><span className="mini-name">{c.name}</span><span className="mini-service">{c.count} atendimento(s)</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   AJUSTES
--------------------------------------------------------- */
function Ajustes({ data, mutate, onOpenPublic }) {
  const [shopName, setShopName] = useState(data.settings.shopName);
  const [openTime, setOpenTime] = useState(data.settings.openTime);
  const [closeTime, setCloseTime] = useState(data.settings.closeTime);
  const [slotMinutes, setSlotMinutes] = useState(data.settings.slotMinutes);
  const [loyaltyTarget, setLoyaltyTarget] = useState(data.settings.loyaltyTarget || 10);
  const [saved, setSaved] = useState(false);

  const submit = (e) => {
    e.preventDefault();
    mutate({ settings: { shopName: shopName.trim() || "Minha Barbearia", openTime, closeTime, slotMinutes: Number(slotMinutes), loyaltyTarget: Number(loyaltyTarget) } });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="view">
      <ViewHeader title="Ajustes" subtitle="Horário de funcionamento, fidelidade e página do cliente" />
      <div className="panel" style={{ maxWidth: 420 }}>
        <div className="panel-title">Dados da barbearia</div>
        <form className="form" onSubmit={submit}>
          <label>Nome da barbearia</label>
          <input value={shopName} onChange={(e) => setShopName(e.target.value)} />
          <label>Abre às</label>
          <input type="time" value={openTime} onChange={(e) => setOpenTime(e.target.value)} />
          <label>Fecha às</label>
          <input type="time" value={closeTime} onChange={(e) => setCloseTime(e.target.value)} />
          <label>Intervalo entre horários (min)</label>
          <select value={slotMinutes} onChange={(e) => setSlotMinutes(e.target.value)}>
            <option value={15}>15 min</option><option value={20}>20 min</option><option value={30}>30 min</option><option value={60}>60 min</option>
          </select>
          <label><Gift size={12} style={{ verticalAlign: "-1px" }} /> A cada quantos atendimentos ganha um brinde de fidelidade?</label>
          <input type="number" min="2" value={loyaltyTarget} onChange={(e) => setLoyaltyTarget(e.target.value)} />
          <div className="form-actions"><button type="submit" className="btn-primary">{saved ? "Salvo ✓" : "Salvar"}</button></div>
        </form>
      </div>
      <div className="panel" style={{ maxWidth: 420 }}>
        <div className="panel-title">Página de agendamento do cliente</div>
        <p style={{ color: "var(--c-muted)", fontSize: 13, margin: "0 0 12px" }}>
          Tela para o cliente marcar o próprio horário sozinho. Aqui no protótipo abre nesta mesma janela — em produção seria um link próprio.
        </p>
        <button className="btn-primary" onClick={onOpenPublic}><Link2 size={16} /> Abrir página do cliente</button>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   PÁGINA PÚBLICA
--------------------------------------------------------- */
function ClientBooking({ data, mutate, onExit }) {
  const [step, setStep] = useState(1);
  const [serviceId, setServiceId] = useState(null);
  const [date, setDate] = useState(todayStr());
  const [time, setTime] = useState(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [done, setDone] = useState(false);

  const service = data.services.find((s) => s.id === serviceId);
  const days = Array.from({ length: 14 }, (_, i) => addDays(todayStr(), i));

  const dayAppointments = useMemo(() => data.appointments
    .filter((a) => a.date === date && a.status !== "cancelado")
    .map((a) => ({ ...a, duration: data.services.find((s) => s.id === a.serviceId)?.duration || 30 })), [data.appointments, data.services, date]);

  const dayBlocks = useMemo(() => data.blocks.filter((b) => b.date === date), [data.blocks, date]);

  const slots = service ? generateSlots(date, service.duration, dayAppointments, data.settings, dayBlocks) : [];

  const confirm = () => {
    if (!name.trim() || !phone.trim() || !serviceId || !time) return;
    const digits = phone.replace(/\D/g, "");
    let client = data.clients.find((c) => c.phone.replace(/\D/g, "") === digits);
    let clients = data.clients;
    if (!client) {
      client = { id: uid(), name: name.trim(), phone: digits, notes: "", birthDate: "" };
      clients = [...clients, client];
    }
    const appt = { id: uid(), clientId: client.id, serviceId, date, time, status: "pendente" };
    mutate({ clients, appointments: [...data.appointments, appt] });
    setDone(true);
  };

  if (done) {
    return (
      <div className="public-wrap">
        <div className="public-card public-success">
          <PartyPopper size={30} />
          <h2>Horário reservado!</h2>
          <p>{service?.name} em {fmtDateLabel(date)} às {time}. A barbearia vai confirmar em breve.</p>
          <button className="btn-primary" onClick={() => { setStep(1); setServiceId(null); setTime(null); setName(""); setPhone(""); setDone(false); }}>Agendar outro horário</button>
          <button className="link-btn" onClick={onExit}>voltar ao painel administrativo</button>
        </div>
      </div>
    );
  }

  return (
    <div className="public-wrap">
      <div className="public-card">
        <div className="public-head">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <img src={logoImg} alt={data.settings.shopName} className="public-logo" />
            <div><div className="brand-tag">{data.settings.shopName}</div><h2>Agende seu horário</h2></div>
          </div>
          <div className="public-steps">{step} / 4</div>
        </div>

        {step === 1 && (
          <div className="public-step">
            <div className="step-label">Escolha o serviço</div>
            <div className="public-services">
              {data.services.map((s) => (
                <button key={s.id} className={"public-service-btn" + (serviceId === s.id ? " selected" : "")} onClick={() => { setServiceId(s.id); setStep(2); }}>
                  <div className="service-name">{s.name}</div><div className="service-meta">{s.duration} min · {fmtBRL(s.price)}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="public-step">
            <div className="step-label">Escolha o dia</div>
            <div className="public-days">
              {days.map((d) => (
                <button key={d} className={"public-day-btn" + (date === d ? " selected" : "")} onClick={() => { setDate(d); setTime(null); }}>{fmtDateLabel(d)}</button>
              ))}
            </div>
            <div className="form-actions" style={{ justifyContent: "space-between" }}>
              <button className="btn-ghost" onClick={() => setStep(1)}><ArrowLeft size={14} /> Voltar</button>
              <button className="btn-primary" onClick={() => setStep(3)}>Ver horários</button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="public-step">
            <div className="step-label">Horários disponíveis — {fmtDateLabel(date)}</div>
            {slots.length === 0 ? <EmptyState text="Sem horários livres neste dia. Escolha outra data." /> : (
              <div className="public-slots">
                {slots.map((t) => <button key={t} className={"public-slot-btn" + (time === t ? " selected" : "")} onClick={() => setTime(t)}>{t}</button>)}
              </div>
            )}
            <div className="form-actions" style={{ justifyContent: "space-between" }}>
              <button className="btn-ghost" onClick={() => setStep(2)}><ArrowLeft size={14} /> Voltar</button>
              <button className="btn-primary" disabled={!time} onClick={() => setStep(4)}>Continuar</button>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="public-step">
            <div className="step-label">Seus dados</div>
            <div className="public-summary">{service?.name} · {fmtDateLabel(date)} às {time} · {fmtBRL(service?.price)}</div>
            <form className="form" onSubmit={(e) => { e.preventDefault(); confirm(); }}>
              <label>Nome</label>
              <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
              <label>WhatsApp</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="11999998888" required />
              <div className="form-actions" style={{ justifyContent: "space-between" }}>
                <button type="button" className="btn-ghost" onClick={() => setStep(3)}><ArrowLeft size={14} /> Voltar</button>
                <button type="submit" className="btn-primary">Confirmar agendamento</button>
              </div>
            </form>
          </div>
        )}

        <button className="link-btn public-exit" onClick={onExit}>voltar ao painel administrativo (modo teste)</button>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   SHARED UI
--------------------------------------------------------- */
function ViewHeader({ title, subtitle }) {
  return <div className="view-header"><h1>{title}</h1><p>{subtitle}</p></div>;
}
function StatusPill({ status }) {
  const meta = STATUS_META[status] || STATUS_META.pendente;
  return <span className="status-pill" style={{ "--pill-color": meta.color }}>{meta.label}</span>;
}
function EmptyState({ text, action, actionLabel }) {
  return <div className="empty"><div className="empty-icon">✂</div><div>{text}</div>{action && <button className="btn-ghost" onClick={action}>{actionLabel}</button>}</div>;
}
function Modal({ title, children, onClose }) {
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal">
        <div className="modal-head"><h3>{title}</h3><button className="icon-btn sm" onClick={onClose}><X size={16} /></button></div>
        {children}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   STYLES
--------------------------------------------------------- */
const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Work+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@500;700&display=swap');

.barb-root {
  --c-void: #15130F; --c-surface: #1F1B14; --c-elevated: #2A2419; --c-border: #3A3226;
  --c-ivory: #F4EEE0; --c-muted: #9C9484; --c-brass: #C9A15A; --c-crimson: #A3453F;
  --c-sage: #6B8A6E; --c-amber: #C08A3E;
  font-family: 'Work Sans', sans-serif; color: var(--c-ivory); background: var(--c-void); min-height: 100%; width: 100%;
}
.barb-root * { box-sizing: border-box; }
.app-grid { display: grid; grid-template-columns: 220px 1fr; min-height: 640px; }
.sidebar { background: var(--c-surface); border-right: 1px solid var(--c-border); padding: 22px 14px; display: flex; flex-direction: column; gap: 22px; }
.brand { display: flex; align-items: center; gap: 10px; padding: 0 6px; }
.brand-mark { width: 36px; height: 36px; object-fit: cover; border-radius: 50%; border: 1px solid var(--c-brass); flex-shrink: 0; }
.brand-name { font-family: 'Bebas Neue', sans-serif; font-size: 18px; letter-spacing: 0.5px; line-height: 1.1; }
.brand-tag { font-size: 10.5px; color: var(--c-muted); text-transform: uppercase; letter-spacing: 0.8px; }
.nav { display: flex; flex-direction: column; gap: 3px; }
.nav-item { display: flex; align-items: center; gap: 10px; background: transparent; border: none; color: var(--c-muted); font-family: inherit; font-size: 13.5px; font-weight: 500; padding: 9px 10px; border-radius: 7px; cursor: pointer; text-align: left; transition: background .15s, color .15s; }
.nav-item:hover { background: var(--c-elevated); color: var(--c-ivory); }
.nav-item.active { background: var(--c-elevated); color: var(--c-brass); }
.public-link { border: 1px dashed var(--c-border); color: var(--c-brass); }
.save-warn { margin-top: auto; display: flex; gap: 6px; align-items: flex-start; font-size: 11px; color: var(--c-amber); padding: 8px; background: var(--c-elevated); border-radius: 6px; }
.overtech-sig { margin-top: auto; font-size: 10px; color: var(--c-muted); text-align: center; padding: 6px 4px 0; letter-spacing: 0.2px; }
.overtech-sig strong { color: var(--c-brass); }
.main { padding: 28px 34px; overflow-y: auto; }
.view { display: flex; flex-direction: column; gap: 18px; }
.view-header h1 { font-family: 'Bebas Neue', sans-serif; font-size: 30px; letter-spacing: 0.5px; margin: 0; }
.view-header p { color: var(--c-muted); margin: 2px 0 0; font-size: 13px; }
.stat-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
.stat-card { background: var(--c-surface); border: 1px solid var(--c-border); border-radius: 10px; padding: 14px; display: flex; flex-direction: column; gap: 6px; position: relative; }
.stat-card svg { color: var(--c-brass); }
.accent-sage svg { color: var(--c-sage); }
.stat-value { font-family: 'JetBrains Mono', monospace; font-size: 22px; font-weight: 700; }
.stat-label { color: var(--c-muted); font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.5px; }
.dash-cols { display: grid; grid-template-columns: 1fr 1.4fr; gap: 16px; align-items: start; }
.panel { background: var(--c-surface); border: 1px solid var(--c-border); border-radius: 10px; padding: 16px; }
.panel-title { font-family: 'Bebas Neue', sans-serif; font-size: 15px; letter-spacing: 0.4px; color: var(--c-brass); margin-bottom: 12px; }
.mini-list { display: flex; flex-direction: column; gap: 8px; }
.mini-row { display: grid; grid-template-columns: 50px 1fr 1fr auto; align-items: center; gap: 8px; font-size: 12.5px; padding: 7px 8px; background: var(--c-elevated); border-radius: 7px; }
.mini-time { font-family: 'JetBrains Mono', monospace; color: var(--c-brass); }
.mini-name { font-weight: 600; }
.mini-service { color: var(--c-muted); }
.date-nav { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.date-label { font-family: 'Bebas Neue', sans-serif; font-size: 16px; text-transform: capitalize; letter-spacing: 0.4px; }
.spacer { flex: 1; }
.link-btn { background: none; border: none; color: var(--c-brass); font-size: 12px; cursor: pointer; text-decoration: underline; }
.icon-btn { background: var(--c-surface); border: 1px solid var(--c-border); color: var(--c-ivory); width: 32px; height: 32px; border-radius: 7px; display: flex; align-items: center; justify-content: center; cursor: pointer; }
.icon-btn:hover { background: var(--c-elevated); }
.icon-btn.sm { width: 26px; height: 26px; }
.btn-primary { display: flex; align-items: center; gap: 6px; background: var(--c-brass); color: var(--c-void); border: none; font-family: inherit; font-weight: 700; font-size: 13px; padding: 9px 14px; border-radius: 7px; cursor: pointer; }
.btn-primary:hover { filter: brightness(1.08); }
.btn-primary:disabled { opacity: 0.4; cursor: not-allowed; }
.btn-ghost { display: flex; align-items: center; gap: 6px; background: transparent; border: 1px solid var(--c-border); color: var(--c-ivory); font-family: inherit; font-size: 13px; padding: 9px 14px; border-radius: 7px; cursor: pointer; }
.ticket-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(270px, 1fr)); gap: 14px; }
.ticket { display: flex; background: var(--c-surface); border: 1px solid var(--c-border); border-radius: 10px; overflow: hidden; position: relative; }
.ticket-punch { position: absolute; left: -8px; top: 50%; transform: translateY(-50%); width: 16px; height: 16px; background: var(--c-void); border-radius: 50%; border: 1px solid var(--c-border); }
.ticket-body { flex: 1; padding: 13px 14px; display: flex; flex-direction: column; gap: 6px; }
.ticket-top { display: flex; justify-content: space-between; align-items: center; }
.ticket-time { display: flex; align-items: center; gap: 5px; font-family: 'JetBrains Mono', monospace; color: var(--c-brass); font-size: 12.5px; }
.ticket-client { font-weight: 700; font-size: 15px; }
.ticket-service { color: var(--c-muted); font-size: 12.5px; }
.ticket-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.ticket-stub { width: 6px; }
.chip { display: inline-flex; align-items: center; gap: 4px; background: var(--c-elevated); border: 1px solid var(--c-border); color: var(--c-ivory); font-family: inherit; font-size: 11px; padding: 5px 9px; border-radius: 20px; cursor: pointer; text-decoration: none; }
.chip-wa { color: var(--c-sage); border-color: var(--c-sage); }
.chip-ok { color: var(--c-brass); border-color: var(--c-brass); }
.chip-danger { color: var(--c-crimson); border-color: var(--c-crimson); }
.status-pill { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; color: var(--pill-color); border: 1px solid var(--pill-color); padding: 3px 8px; border-radius: 20px; }
.toolbar { display: flex; align-items: center; gap: 10px; }
.search { display: flex; align-items: center; gap: 7px; background: var(--c-surface); border: 1px solid var(--c-border); border-radius: 7px; padding: 7px 10px; color: var(--c-muted); width: 240px; }
.search input { background: none; border: none; outline: none; color: var(--c-ivory); font-family: inherit; font-size: 13px; width: 100%; }
.table { border: 1px solid var(--c-border); border-radius: 10px; overflow: hidden; }
.table-head, .table-row { display: grid; grid-template-columns: 1.3fr 1fr 0.8fr 1.6fr 70px; gap: 10px; padding: 10px 14px; align-items: center; }
.table-head { background: var(--c-elevated); font-size: 11px; text-transform: uppercase; letter-spacing: 0.4px; color: var(--c-muted); }
.table-row { border-top: 1px solid var(--c-border); font-size: 13px; background: var(--c-surface); }
.cell-strong { font-weight: 600; }
.cell-muted { color: var(--c-muted); font-size: 12px; }
.row-actions { display: flex; gap: 6px; justify-content: flex-end; }
.tag { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; padding: 3px 7px; border-radius: 20px; }
.tag-sage { color: var(--c-sage); border: 1px solid var(--c-sage); }
.tag-crimson { color: var(--c-crimson); border: 1px solid var(--c-crimson); }
.service-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 12px; }
.service-card { background: var(--c-surface); border: 1px solid var(--c-border); border-radius: 10px; padding: 14px; display: flex; flex-direction: column; gap: 8px; }
.service-name { font-weight: 700; font-size: 14px; }
.service-meta { color: var(--c-muted); font-size: 12px; font-family: 'JetBrains Mono', monospace; }
.dre { background: var(--c-surface); border: 1px solid var(--c-border); border-radius: 10px; padding: 6px 16px; }
.dre-row { display: flex; justify-content: space-between; padding: 12px 0; font-size: 13.5px; border-bottom: 1px solid var(--c-border); }
.dre-row:last-child { border-bottom: none; }
.dre-total { font-family: 'Bebas Neue', sans-serif; font-size: 17px; letter-spacing: 0.4px; }
.dre-pos { color: var(--c-sage); font-family: 'JetBrains Mono', monospace; font-weight: 700; }
.dre-neg { color: var(--c-crimson); font-family: 'JetBrains Mono', monospace; font-weight: 700; }
.empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 30px; color: var(--c-muted); font-size: 13px; text-align: center; }
.empty-icon { font-size: 22px; color: var(--c-border); }
.modal-backdrop { position: fixed; inset: 0; background: rgba(10, 9, 6, 0.65); display: flex; align-items: center; justify-content: center; z-index: 50; padding: 20px; }
.modal { background: var(--c-surface); border: 1px solid var(--c-border); border-radius: 12px; width: 380px; max-width: 100%; padding: 18px 20px 20px; max-height: 88vh; overflow-y: auto; }
.modal-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
.modal-head h3 { font-family: 'Bebas Neue', sans-serif; font-size: 18px; margin: 0; letter-spacing: 0.4px; }
.form { display: flex; flex-direction: column; gap: 5px; }
.form label { font-size: 11.5px; color: var(--c-muted); text-transform: uppercase; letter-spacing: 0.4px; margin-top: 8px; }
.form input, .form select, .form textarea { background: var(--c-elevated); border: 1px solid var(--c-border); color: var(--c-ivory); border-radius: 7px; padding: 9px 10px; font-family: inherit; font-size: 13.5px; outline: none; }
.form input:focus, .form select:focus, .form textarea:focus { border-color: var(--c-brass); }
.form-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.block-list { display: flex; flex-direction: column; gap: 6px; }
.block-row { display: flex; align-items: center; gap: 8px; font-size: 12.5px; background: var(--c-elevated); border: 1px dashed var(--c-crimson); color: var(--c-ivory); padding: 7px 10px; border-radius: 8px; }
.block-row .icon-btn.sm { margin-left: auto; }
.recurring-alert { display: flex; align-items: center; gap: 8px; background: var(--c-elevated); border: 1px solid var(--c-amber); color: var(--c-amber); padding: 10px 12px; border-radius: 8px; font-size: 12.5px; }
.loyalty-box { display: flex; gap: 10px; align-items: flex-start; background: var(--c-elevated); border-radius: 8px; padding: 10px 12px; color: var(--c-brass); }
.loyalty-text { font-size: 11.5px; color: var(--c-muted); margin-top: 3px; }
.loyalty-bar { height: 6px; background: var(--c-border); border-radius: 6px; margin: 6px 0; overflow: hidden; }
.loyalty-fill { height: 100%; background: var(--c-brass); }
.public-wrap { min-height: 640px; display: flex; align-items: center; justify-content: center; padding: 30px; background: radial-gradient(circle at 50% 0%, #241f16, var(--c-void)); }
.public-card { background: var(--c-surface); border: 1px solid var(--c-border); border-radius: 14px; padding: 26px; width: 440px; max-width: 100%; }
.public-head { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 18px; }
.public-logo { width: 44px; height: 44px; object-fit: cover; border-radius: 50%; border: 1px solid var(--c-brass); flex-shrink: 0; }
.public-head h2 { font-family: 'Bebas Neue', sans-serif; font-size: 24px; margin: 2px 0 0; letter-spacing: 0.4px; }
.public-steps { font-family: 'JetBrains Mono', monospace; color: var(--c-brass); font-size: 12px; border: 1px solid var(--c-border); padding: 4px 8px; border-radius: 20px; height: fit-content; }
.step-label { font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--c-muted); margin-bottom: 10px; }
.public-services { display: flex; flex-direction: column; gap: 8px; }
.public-service-btn { text-align: left; background: var(--c-elevated); border: 1px solid var(--c-border); border-radius: 9px; padding: 12px 14px; cursor: pointer; color: var(--c-ivory); }
.public-service-btn.selected, .public-service-btn:hover { border-color: var(--c-brass); }
.public-days { display: flex; flex-wrap: wrap; gap: 7px; margin-bottom: 6px; }
.public-day-btn { background: var(--c-elevated); border: 1px solid var(--c-border); color: var(--c-ivory); border-radius: 8px; padding: 8px 10px; font-size: 11.5px; cursor: pointer; text-transform: capitalize; }
.public-day-btn.selected { border-color: var(--c-brass); color: var(--c-brass); }
.public-slots { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 6px; }
.public-slot-btn { background: var(--c-elevated); border: 1px solid var(--c-border); color: var(--c-ivory); border-radius: 8px; padding: 9px 0; font-family: 'JetBrains Mono', monospace; font-size: 13px; cursor: pointer; }
.public-slot-btn.selected { border-color: var(--c-brass); color: var(--c-brass); background: rgba(201,161,90,0.12); }
.public-summary { background: var(--c-elevated); border-radius: 8px; padding: 10px 12px; font-size: 13px; color: var(--c-brass); margin-bottom: 4px; }
.public-exit { display: block; margin: 18px auto 0; opacity: 0.7; }
.public-success { text-align: center; display: flex; flex-direction: column; align-items: center; gap: 10px; }
.public-success svg { color: var(--c-brass); }
.public-success h2 { font-family: 'Bebas Neue', sans-serif; font-size: 22px; margin: 0; }
.public-success p { color: var(--c-muted); font-size: 13.5px; margin: 0 0 8px; }
@media (max-width: 720px) {
  .app-grid { grid-template-columns: 1fr; }
  .sidebar { flex-direction: row; overflow-x: auto; }
  .stat-grid { grid-template-columns: repeat(2, 1fr); }
  .dash-cols { grid-template-columns: 1fr; }
  .table-head, .table-row { grid-template-columns: 1fr; }
  .public-slots { grid-template-columns: repeat(3, 1fr); }
}
`;
