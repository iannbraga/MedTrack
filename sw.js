// MedTrack Service Worker — notificações locais agendadas
// Estratégia: verificação periódica a cada 60s via setInterval dentro do SW.
// Quando o horário configurado bater com o horário atual (mesma hora e minuto),
// o SW exibe a notificação. O flag "notif_firedToday" evita reenvio no mesmo dia.

const SW_VERSION = '1.0.0';

// ── INSTALL & ACTIVATE ───────────────────────────────────────────
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => {
  e.waitUntil(self.clients.claim());
  startScheduler();
});

// ── MESSAGE: recebe horário configurado da página ─────────────────
self.addEventListener('message', event => {
  if (event.data?.type === 'SET_NOTIF_TIME') {
    // Persiste no SW state (sobrevive enquanto SW estiver ativo)
    self.notifTime = event.data.time;       // "HH:MM"
    self.notifEnabled = event.data.enabled; // boolean
    // Também reinicia o agendador para reagir imediatamente
    if (self._schedulerInterval) clearInterval(self._schedulerInterval);
    startScheduler();
  }
});

// ── SCHEDULER ────────────────────────────────────────────────────
function startScheduler() {
  if (self._schedulerInterval) clearInterval(self._schedulerInterval);

  self._schedulerInterval = setInterval(() => {
    if (!self.notifEnabled || !self.notifTime) return;

    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const currentHHMM = `${hh}:${mm}`;
    const todayKey = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;

    if (currentHHMM === self.notifTime && self._lastFiredDate !== todayKey) {
      self._lastFiredDate = todayKey;
      fireNotification();
    }
  }, 30_000); // verifica a cada 30 segundos (boa precisão, baixo custo)
}

// ── NOTIFICATION ─────────────────────────────────────────────────
function fireNotification() {
  const title = '💊 MedTrack — Hora da dose!';
  const options = {
    body: 'Não esqueça de registrar sua Prednisona hoje.',
    icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><text y='52' font-size='52'>💊</text></svg>",
    badge: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><text y='52' font-size='52'>💊</text></svg>",
    tag: 'medtrack-dose',          // substitui notif anterior se ainda aberta
    renotify: false,
    requireInteraction: false,
    silent: false,
    vibrate: [200, 100, 200],
    data: { url: self.registration.scope },
    actions: [
      { action: 'mark', title: '✔ Registrar dose' },
      { action: 'dismiss', title: 'Dispensar' },
    ],
  };

  self.registration.showNotification(title, options).catch(console.error);
}

// ── CLICK NA NOTIFICAÇÃO ─────────────────────────────────────────
self.addEventListener('notificationclick', event => {
  event.notification.close();

  if (event.action === 'dismiss') return;

  // Abre/foca a aba do app
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
      const existing = clients.find(c => c.url.includes('index.html') || c.url === self.registration.scope);
      if (existing) {
        existing.focus();
        // Envia mensagem para o app marcar a dose
        if (event.action === 'mark') existing.postMessage({ type: 'MARK_TODAY' });
      } else {
        self.clients.openWindow(self.registration.scope);
      }
    })
  );
});
