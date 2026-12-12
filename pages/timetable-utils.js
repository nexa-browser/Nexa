// Nexa — emploi du temps : alternance semaine A / B (partagé entre les pages et le processus principal).
(function (root) {
  const pad = (n) => String(n).padStart(2, '0');
  const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const toMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  function mondayOf(date) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d;
  }
  // swap : l'utilisateur a inversé A et B (ex. après des vacances)
  function weekLetter(tt, date, swap) {
    const ref = tt?.weeks?.ref;
    if (!ref) return null;
    const [y, m, d] = ref.split('-').map(Number);
    const weeks = Math.round((mondayOf(date) - mondayOf(new Date(y, m - 1, d))) / (7 * 864e5));
    const same = ((weeks % 2) + 2) % 2 === 0;
    const refW = tt.weeks.refWeek || 'A';
    const other = refW === 'A' ? 'B' : 'A';
    let w = same ? refW : other;
    if (swap) w = w === 'A' ? 'B' : 'A';
    return w;
  }
  function coursesFor(tt, date, swap, forceWeek) {
    if (!tt) return [];
    const k = dayKey(date);
    const w = forceWeek || weekLetter(tt, date, swap);
    return tt.courses
      .filter((c) => c.day === date.getDay() && (!c.date || c.date === k) && (!c.week || !w || c.week === w))
      .sort((a, b) => toMin(a.start) - toMin(b.start));
  }
  const api = { weekLetter, coursesFor, mondayOf, dayKey, toMin };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NexaTT = api;
})(typeof window !== 'undefined' ? window : globalThis);
