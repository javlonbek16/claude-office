// Mehmon rejimi: body.guest klassi (CSS terminal/boshqaruvni yopadi) va drawer'dagi izoh.
export function mount(note, { store }) {
  const render = () => {
    const g = store.get().guest;
    document.body.classList.toggle("guest", g);
    note.hidden = false;   // ko'rinishi CSS'da: faqat body.guest bo'lsa
  };
  store.subscribe((s) => s.guest, render);
  render();
}
