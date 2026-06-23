const { createApp, ref, computed, reactive } = Vue;

// ─── TREATMENT PHASES ────────────────────────────────────────────
// Each phase: label, dose(mg), days, pills (based on 20mg tablets)
const PHASES = [
  { label: 'Tratamento Inicial', dose: 60, days: 30, pills: 3 },
  { label: 'Desmame S1', dose: 50, days: 7, pills: 2.5 },
  { label: 'Desmame S2', dose: 40, days: 7, pills: 2 },
  { label: 'Desmame S3', dose: 30, days: 7, pills: 1.5 },
  { label: 'Desmame S4', dose: 20, days: 7, pills: 1 },
  { label: 'Desmame S5', dose: 10, days: 7, pills: 0.5 },
];

const TOTAL_DAYS = PHASES.reduce((s, p) => s + p.days, 0); // 65

// ─── HELPERS ────────────────────────────────────────────────────
/**
 * Converte um Date para YYYY-MM-DD usando fuso LOCAL (não UTC).
 * toISOString() usaria UTC e mudaria a data a partir das 21h em Brasília (UTC-3).
 */
function localIso(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Soma N dias a YYYY-MM-DD e devolve nova YYYY-MM-DD no fuso local.
 * 'T00:00:00' sem 'Z' faz o JS interpretar no fuso local,
 * então setDate() não cruza meia-noite UTC no meio do cálculo.
 */
function addDays(isoStr, n) {
  const d = new Date(isoStr + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return localIso(d);
}

/** Format YYYY-MM-DD → "22 jun. 2026" */
function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
}

/**
 * today() → YYYY-MM-DD no fuso local (evita bug UTC do toISOString em UTC-3).
 * Ex: às 22h em Brasília, new Date().toISOString() já retorna o dia seguinte.
 */
function today() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** HH:MM local */
function nowTime() {
  const d = new Date();
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

/** Constrói array com todos os 65 dias do cronograma */
function buildSchedule(startDate) {
  const days = [];
  let offset = 0;
  PHASES.forEach(ph => {
    for (let i = 0; i < ph.days; i++) {
      days.push({
        dayNum: offset + i + 1,
        date: addDays(startDate, offset + i),
        phase: ph.label,
        dose: ph.dose,
        pills: ph.pills,
        takenAt: null,
      });
    }
    offset += ph.days;
  });
  return days;
}

// ─── VUE APP ────────────────────────────────────────────────────
createApp({
  setup() {

    // ── STATE ─────────────────────────────────────────────────────
    const startDate = ref(localStorage.getItem('med_startDate') || '');
    const inputDate = ref(today());
    const tab = ref('dash');
    const calFilter = ref('Todos');

    // Mapa persistente: dayNum → "HH:MM" quando tomado
    const takenMap = reactive(JSON.parse(localStorage.getItem('med_taken') || '{}'));

    // ── NOTIFICAÇÕES ──────────────────────────────────────────────
    const notifEnabled = ref(localStorage.getItem('med_notif_enabled') === 'true');
    const notifTime    = ref(localStorage.getItem('med_notif_time') || '08:00');
    const notifPermission = ref(
      'Notification' in window ? Notification.permission : 'unsupported'
    );

    // ── COMPUTED BÁSICOS ──────────────────────────────────────────

    const phases = computed(() => PHASES);
    const totalDays = computed(() => TOTAL_DAYS);

    /** Data do último dia do tratamento (YYYY-MM-DD) */
    const endDate = computed(() =>
      startDate.value ? addDays(startDate.value, TOTAL_DAYS - 1) : ''
    );

    /**
     * Três estados mutuamente exclusivos:
     *   'before'  → hoje < startDate  (ainda não começou)
     *   'active'  → startDate ≤ hoje ≤ endDate
     *   'finished'→ hoje > endDate
     */
    const treatmentState = computed(() => {
      if (!startDate.value) return 'before';
      const t = today();
      if (t < startDate.value) return 'before';
      if (t > endDate.value) return 'finished';
      return 'active';
    });

    const treatmentNotStarted = computed(() => treatmentState.value === 'before');
    const allDone = computed(() => treatmentState.value === 'finished');

    /** Dias até o início (só relevante quando before) */
    const daysUntilStart = computed(() => {
      if (!treatmentNotStarted.value) return 0;
      const msPerDay = 24 * 60 * 60 * 1000;
      const start = new Date(startDate.value + 'T00:00:00').getTime();
      const now = new Date(today() + 'T00:00:00').getTime();
      return Math.round((start - now) / msPerDay);
    });

    /** Cronograma completo com takenAt mesclado do localStorage */
    const schedule = computed(() => {
      if (!startDate.value) return [];
      const days = buildSchedule(startDate.value);
      days.forEach(d => { d.takenAt = takenMap[d.dayNum] || null; });
      return days;
    });

    /** Entrada do cronograma correspondente a hoje (null se fora do período) */
    const todaySchedule = computed(() =>
      schedule.value.find(d => d.date === today()) ?? null
    );

    const todayTaken = computed(() => !!todaySchedule.value?.takenAt);
    const todayTime = computed(() => todaySchedule.value?.takenAt ?? '');

    /**
     * Número do dia atual no tratamento:
     *   0          → antes do início
     *   1..65      → durante o tratamento (baseado na data de hoje)
     *   TOTAL_DAYS → após o término
     */
    const currentDayNum = computed(() => {
      if (treatmentState.value === 'before') return 0;
      if (treatmentState.value === 'finished') return TOTAL_DAYS;
      return todaySchedule.value?.dayNum ?? 0;
    });

    /**
     * Progresso geral (0–100%).
     * No Dia 1 = 0%, no Dia 65 = ~98%, finalizado = 100%.
     */
    const progressPct = computed(() => {
      if (treatmentState.value === 'before') return 0;
      if (treatmentState.value === 'finished') return 100;
      // Ex: dia 1 → (1-1)/65*100 = 0%; dia 33 → 49%
      return Math.round(((currentDayNum.value - 1) / TOTAL_DAYS) * 100);
    });

    // ── ESTATÍSTICAS ──────────────────────────────────────────────

    /** Doses efetivamente marcadas como tomadas */
    const daysDone = computed(() =>
      schedule.value.filter(d => !!d.takenAt).length
    );

    /**
     * Dias que já deveriam ter sido tomados (startDate ≤ data ≤ hoje)
     * e NÃO foram registrados → doses perdidas.
     * Dias futuros nunca são "perdidos".
     */
    const missedCount = computed(() => {
      if (treatmentState.value === 'before') return 0;
      const t = today();
      return schedule.value.filter(d => !d.takenAt && d.date >= startDate.value && d.date <= t).length;
    });

    /**
     * Dias restantes = dias ainda não tomados E com data > hoje.
     * Não inclui hoje (será "perdido" ou "tomado" ao fim do dia).
     */
    const daysLeft = computed(() => {
      if (treatmentState.value === 'finished') return 0;
      const t = today();
      return schedule.value.filter(d => !d.takenAt && d.date > t).length;
    });

    /**
     * Adesão = (tomados / dias que já passaram incluindo hoje) × 100.
     * "Dias que já passaram" = startDate até hoje.
     * Antes do tratamento: sem adesão ainda (0%).
     */
    const adherencePct = computed(() => {
      if (treatmentState.value === 'before') return 0;
      const t = today();
      const pastDays = schedule.value.filter(d => d.date >= startDate.value && d.date <= t).length;
      if (pastDays === 0) return 0;
      return Math.round((daysDone.value / pastDays) * 100);
    });

    // ── DISPLAY: dose/comprimidos/fase ────────────────────────────

    /**
     * O que mostrar no hero:
     *   before   → dados do Dia 1 (prévia do que vem)
     *   active   → dados de hoje
     *   finished → último dia
     */
    const displayDay = computed(() => {
      if (treatmentState.value === 'active') return todaySchedule.value;
      if (treatmentState.value === 'before') return schedule.value[0] ?? null;
      if (treatmentState.value === 'finished') return schedule.value[TOTAL_DAYS - 1] ?? null;
      return null;
    });

    const activeDose = computed(() => displayDay.value?.dose ?? 0);
    const activePills = computed(() => displayDay.value?.pills ?? 0);
    const activePhase = computed(() => displayDay.value?.phase ?? '—');

    // ── RING SVG ──────────────────────────────────────────────────

    const ringCirc = computed(() => 2 * Math.PI * 38);
    const ringOffset = computed(() =>
      ringCirc.value - (progressPct.value / 100) * ringCirc.value
    );
    const ringColor = computed(() => {
      const p = progressPct.value;
      if (p >= 80) return '#4CAF93';
      if (p >= 40) return '#5B9BD5';
      return '#F4A261';
    });

    // ── TIMELINE ──────────────────────────────────────────────────

    /**
     * Índice da fase atual (0–5).
     * before    → -1 (nenhuma fase ativa ainda)
     * finished  → 6  (todas concluídas)
     */
    const currentPhaseIdx = computed(() => {
      if (treatmentState.value === 'before') return -1;
      if (treatmentState.value === 'finished') return PHASES.length;
      const t = today();
      let offset = 0;
      for (let i = 0; i < PHASES.length; i++) {
        const phStart = addDays(startDate.value, offset);
        const phEnd = addDays(startDate.value, offset + PHASES[i].days - 1);
        if (t >= phStart && t <= phEnd) return i;
        offset += PHASES[i].days;
      }
      return PHASES.length;
    });

    function timelineDotClass(i) {
      const ci = currentPhaseIdx.value;
      if (ci === -1) return '';           // antes do início: nenhum destaque
      if (i < ci) return 'done';
      if (i === ci) return 'current';
      return '';
    }

    function timelineColor(i) {
      const ci = currentPhaseIdx.value;
      if (ci === -1) return 'var(--text-muted)';
      if (i < ci) return 'var(--green)';
      if (i === ci) return 'var(--amber)';
      return 'var(--text-muted)';
    }

    // ── CALENDÁRIO ────────────────────────────────────────────────

    /**
     * Status de cada dia para cores e badges:
     *   'taken'  → foi marcado como tomado
     *   'today'  → é hoje e ainda não tomado (só se active)
     *   'missed' → passou da data sem ser tomado
     *   'future' → ainda não chegou
     */
    function dayStatus(day) {
      if (day.takenAt) return 'taken';
      const t = today();
      if (treatmentState.value === 'active' && day.date === t) return 'today';
      if (day.date < t && day.date >= startDate.value) return 'missed';
      return 'future';
    }

    function calDayClass(day) {
      const s = dayStatus(day);
      if (s === 'taken') return 'done';
      if (s === 'today') return 'today';
      if (s === 'missed') return 'missed';
      return 'future';
    }

    function calNumClass(day) { return calDayClass(day); }

    const filteredCalendar = computed(() => {
      const all = schedule.value;
      if (calFilter.value === 'Todos') return all;
      if (calFilter.value === 'Tomado') return all.filter(d => dayStatus(d) === 'taken');
      if (calFilter.value === 'Perdido') return all.filter(d => dayStatus(d) === 'missed');
      if (calFilter.value === 'Pendente') return all.filter(d => {
        const s = dayStatus(d);
        return s === 'today' || s === 'future';
      });
      return all;
    });

    // ── HISTÓRICO ────────────────────────────────────────────────

    const takenHistory = computed(() =>
      schedule.value.filter(d => d.takenAt).slice().reverse()
    );

    // ── AÇÕES ────────────────────────────────────────────────────

    function initTreatment() {
      if (!inputDate.value) return;
      startDate.value = inputDate.value;
      localStorage.setItem('med_startDate', inputDate.value);
    }

    function confirmReset() {
      if (confirm('Tem certeza? Todo o histórico será apagado.')) {
        localStorage.removeItem('med_startDate');
        localStorage.removeItem('med_taken');
        Object.keys(takenMap).forEach(k => delete takenMap[k]);
        startDate.value = '';
        inputDate.value = today();
        tab.value = 'dash';
      }
    }

    function markDay(dayNum) {
      takenMap[dayNum] = nowTime();
      localStorage.setItem('med_taken', JSON.stringify({ ...takenMap }));
    }

    function markToday() {
      if (todaySchedule.value) markDay(todaySchedule.value.dayNum);
    }

    function exportJson() {
      const data = {
        exportedAt: new Date().toISOString(),
        startDate: startDate.value,
        endDate: endDate.value,
        medication: 'Prednisona 20mg',
        history: takenHistory.value.map(d => ({
          dayNum: d.dayNum,
          date: d.date,
          phase: d.phase,
          dose: d.dose + 'mg',
          pills: d.pills,
          takenAt: d.takenAt,
        })),
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `medtrack-historico-${today()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    }

    // ── SW REGISTRATION & NOTIF LOGIC ────────────────────────────

    let swReg = null; // guarda o registro do SW

    async function registerSW() {
      if (!('serviceWorker' in navigator)) return;
      try {
        swReg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
        // Ouve mensagens do SW (ex: marcar dose ao clicar na notif)
        navigator.serviceWorker.addEventListener('message', event => {
          if (event.data?.type === 'MARK_TODAY') markToday();
        });
      } catch (e) {
        console.warn('SW não registrado:', e);
      }
    }

    function syncSWTime() {
      if (!swReg?.active) return;
      swReg.active.postMessage({
        type: 'SET_NOTIF_TIME',
        time: notifTime.value,
        enabled: notifEnabled.value,
      });
    }

    async function requestPermission() {
      if (!('Notification' in window)) {
        notifPermission.value = 'unsupported';
        return;
      }
      const result = await Notification.requestPermission();
      notifPermission.value = result;
      if (result === 'granted' && !notifEnabled.value) {
        notifEnabled.value = true;
        saveNotifSettings();
      }
    }

    async function toggleNotif() {
      if (!notifEnabled.value) {
        // Ativar: pede permissão se necessário
        if (notifPermission.value !== 'granted') {
          await requestPermission();
          if (notifPermission.value !== 'granted') return; // usuário negou
        }
        notifEnabled.value = true;
      } else {
        notifEnabled.value = false;
      }
      saveNotifSettings();
    }

    function saveNotifSettings() {
      localStorage.setItem('med_notif_enabled', notifEnabled.value);
      localStorage.setItem('med_notif_time', notifTime.value);
      syncSWTime();
    }

    async function testNotif() {
      if (notifPermission.value !== 'granted') return;
      if (swReg) {
        await swReg.showNotification('💊 MedTrack — Teste', {
          body: `Notificações funcionando! Lembrete ativo para ${notifTime.value}.`,
          tag: 'medtrack-test',
          icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><text y='52' font-size='52'>💊</text></svg>",
          vibrate: [200, 100, 200],
        });
      } else {
        new Notification('💊 MedTrack — Teste', {
          body: `Notificações funcionando! Lembrete ativo para ${notifTime.value}.`,
        });
      }
    }

    // Inicializa SW ao montar
    registerSW().then(() => {
      // Aguarda SW ficar ativo e sincroniza o horário salvo
      if (swReg) {
        const trySync = () => {
          if (swReg.active) { syncSWTime(); }
          else { setTimeout(trySync, 500); }
        };
        trySync();
      }
    });

    return {
      // estado
      startDate, inputDate, tab, calFilter,
      // computed
      phases, totalDays, schedule, endDate,
      treatmentState, treatmentNotStarted, allDone,
      daysUntilStart,
      todaySchedule, todayTaken, todayTime,
      currentDayNum,
      progressPct,
      daysDone, missedCount, daysLeft, adherencePct,
      activeDose, activePills, activePhase,
      ringCirc, ringOffset, ringColor,
      currentPhaseIdx,
      filteredCalendar, takenHistory,
      // métodos
      initTreatment, confirmReset, markDay, markToday,
      dayStatus, calDayClass, calNumClass,
      timelineDotClass, timelineColor,
      exportJson, fmtDate,
      // notificações
      notifEnabled, notifTime, notifPermission,
      toggleNotif, requestPermission, saveNotifSettings, testNotif,
    };
  }
}).mount('#app');