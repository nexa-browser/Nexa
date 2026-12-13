// Nexa — icônes des espaces (traits, comme le reste de l'interface). Partagé par la barre et nexa://spaces.
(function (root) {
  const I = {
    home: '<path d="M4.5 10.2L12 4.5l7.5 5.7V19a1.5 1.5 0 0 1-1.5 1.5h-3.5v-5h-5v5H6A1.5 1.5 0 0 1 4.5 19z"/>',
    book: '<path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H19v13H6.5A1.5 1.5 0 0 0 5 18.5z"/><path d="M5 18.5A1.5 1.5 0 0 0 6.5 20H19v-3"/><path d="M9 8h6"/>',
    work: '<rect x="3.5" y="7.5" width="17" height="12" rx="2.5"/><path d="M9 7.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v1.5M3.5 12.5h17"/>',
    bag: '<path d="M5.5 8h13l-1 11.5h-11z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/>',
    game: '<rect x="3" y="7.5" width="18" height="10.5" rx="5"/><path d="M8 10.8v4M6 12.8h4"/><path d="M15.5 11.8h.01M17.5 13.8h.01"/>',
    music: '<path d="M9 17.5V6l10-2v11.5"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/>',
    chat: '<path d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-4 3.5V16a2 2 0 0 1-2-2z"/>',
    code: '<path d="M8.5 8L4.5 12l4 4M15.5 8l4 4-4 4M13.5 5.5l-3 13"/>',
    heart: '<path d="M12 19s-7-4.4-7-9.5A3.8 3.8 0 0 1 12 7.4a3.8 3.8 0 0 1 7 2.1C19 14.6 12 19 12 19z"/>',
    star: '<path d="M12 4l2.45 4.97 5.48.8-3.96 3.86.93 5.46L12 16.5l-4.9 2.59.93-5.46-3.96-3.86 5.48-.8z"/>',
  };
  root.NexaSpaceIcons = I;
  root.nexaSpaceIcon = (k, cls = 'ico') => `<svg class="${cls}" viewBox="0 0 24 24">${I[k] || I.star}</svg>`;
})(window);
