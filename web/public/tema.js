// Aplica el tema guardado antes de pintar.
try { var t = localStorage.getItem('caudal-tema'); if (t === 'claro' || t === 'oscuro') document.documentElement.dataset.tema = t; } catch (e) { /* sin almacenamiento */ }
