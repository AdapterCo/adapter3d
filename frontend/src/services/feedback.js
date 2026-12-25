// Avisos e confirmações do site, no lugar de alert/confirm/prompt do navegador.
// As funções podem ser chamadas de qualquer lugar; quem desenha é o
// <FeedbackHost /> (components/FeedbackHost.jsx), montado uma vez no App.
let state = { toasts: [], dialog: null };
let seq = 0;
const listeners = new Set();
const set = (patch) => { state = { ...state, ...patch }; listeners.forEach(fn => fn()); };

export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const getState = () => state;

export const dismissToast = (id) => set({ toasts: state.toasts.filter(t => t.id !== id) });

function show(text, kind, ms) {
  const id = ++seq;
  set({ toasts: [...state.toasts.slice(-2), { id, text, kind }] });
  setTimeout(() => dismissToast(id), ms);
}
export const toast = (text) => show(text, 'ok', 4000);
// Erro fica mais tempo: a pessoa precisa ler e corrigir.
export const toastError = (text) => show(text, 'error', 9000);

const open = (dialog) => new Promise(resolve => {
  state.dialog?.resolve(null); // nunca deixa uma pergunta anterior sem resposta
  set({ dialog: { id: ++seq, ...dialog, resolve } });
});
export const closeDialog = (value) => {
  const { dialog } = state;
  set({ dialog: null });
  dialog?.resolve(value);
};

// Promise<boolean>. Ex.: if (!await askConfirm({ title: 'Remover?', confirm: 'Remover' })) return;
export const askConfirm = (options) => open(options).then(v => v === true);
// Promise<string|null> (null = cancelou).
export const askText = (options) => open({ ...options, input: true }).then(v => (typeof v === 'string' ? v : null));

export async function copyText(text, message = 'Link copiado.') {
  try {
    await navigator.clipboard.writeText(text);
    toast(message);
  } catch {
    // Sem permissão para copiar: mostra o texto já selecionado.
    await askText({ title: 'Copie o link', value: text, readOnly: true, confirm: 'Pronto', cancel: '' });
  }
}
