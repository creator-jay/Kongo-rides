const ready = navigator.serviceWorker?.register('sw.js').catch(() => null);
// Browsers only allow the permission question after a tap
addEventListener('click', () => { if (window.Notification?.permission === 'default') Notification.requestPermission(); }, { once: true });
export async function notify(text) {
  navigator.vibrate?.([200, 100, 200]);
  if (window.Notification?.permission !== 'granted') return;
  (await ready)?.showNotification('Kongo Rides', { body: text, icon: 'icons/icon-192.png', tag: 'kongo' });
}
