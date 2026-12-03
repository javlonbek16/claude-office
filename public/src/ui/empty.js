// "Ofis hali bo'sh" — ofis yo'q bo'lsa ko'rinadi. (3-bosqichda yangi dizayn bilan almashadi.)
export function mount(box, { store }) {
  const render = () => { box.hidden = !!store.get().office; };
  store.subscribe((s) => !!s.office, render);
  render();
}
