const root = document.documentElement;
let saved;
try { saved = localStorage.getItem('theme'); } catch {}
const button = document.createElement('button');
button.id = 'theme'; button.type = 'button'; button.className = 'glass';
function apply(theme) {
  root.dataset.theme = theme;
  button.textContent = theme === 'dark' ? '☀' : '☾';
  button.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
}
apply(saved || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
button.onclick = () => {
  const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
  apply(next);
  try { localStorage.setItem('theme', next); } catch {}
};
document.body.append(button);
