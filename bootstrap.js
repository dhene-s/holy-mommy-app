// Appearance is device-local and independent of the feeding database.
try {
  document.documentElement.dataset.appearance =
    localStorage.getItem("holy-mommy-appearance") === "classic" ? "classic" : "story";
} catch {
  document.documentElement.dataset.appearance = "story";
}

// Runs independently of app modules, including when a module fails to download.
setTimeout(() => {
  const screen = document.getElementById('app');
  if (screen?.dataset.booting !== 'true') return;
  screen.dataset.booting = 'false';
  screen.innerHTML = '<h1>Не получилось загрузить приложение</h1><p>Проверьте соединение и откройте приложение снова. Сохранённые данные остаются на устройстве.</p><button id="retry-start">Попробовать снова</button>';
  document.getElementById('retry-start').addEventListener('click', () => location.reload());
}, 20000);
