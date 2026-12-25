import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import { subscribe, getState, dismissToast, closeDialog } from '../services/feedback';

function Dialog({ d }) {
  const ref = useRef(null);
  const [value, setValue] = useState(d.value || '');

  // <dialog> nativo: prende o foco, fecha no Esc e devolve o foco ao sair.
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);

  const submit = (e) => {
    e.preventDefault();
    closeDialog(d.input ? value : true);
  };

  return (
    <dialog ref={ref} aria-labelledby="fb-title" onCancel={(e) => { e.preventDefault(); closeDialog(null); }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl p-0 text-gray-900 shadow-2xl backdrop:bg-black/50">
      <form onSubmit={submit} className="p-6">
        <h2 id="fb-title" className="text-lg font-semibold">{d.title}</h2>
        {d.text && <p className="mt-2 text-gray-700 whitespace-pre-line">{d.text}</p>}
        {d.input && (
          <label className="mt-4 block text-sm font-medium text-gray-700">
            {d.label}
            <input value={value} readOnly={d.readOnly} onChange={(e) => setValue(e.target.value)} onFocus={(e) => d.readOnly && e.target.select()}
              autoComplete="off" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base font-normal outline-none focus:ring-2 focus:ring-blue-500" />
          </label>
        )}
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          {d.cancel !== '' && (
            <button type="button" autoFocus={d.danger && !d.input} onClick={() => closeDialog(null)} className="rounded-lg border border-gray-300 px-4 py-2 font-medium hover:bg-gray-50">{d.cancel || 'Voltar'}</button>
          )}
          <button className={`rounded-lg px-4 py-2 font-medium text-white ${d.danger ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'}`}>{d.confirm || 'Confirmar'}</button>
        </div>
      </form>
    </dialog>
  );
}

export default function FeedbackHost() {
  const { toasts, dialog } = useSyncExternalStore(subscribe, getState);
  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[100] flex flex-col items-center gap-2 px-4" aria-live="polite">
        {toasts.map(t => (
          <div key={t.id} role={t.kind === 'error' ? 'alert' : undefined}
            className={`pointer-events-auto flex max-w-md items-start gap-3 rounded-lg px-4 py-3 text-white shadow-lg ${t.kind === 'error' ? 'bg-red-700' : 'bg-gray-900'}`}>
            {t.kind === 'error' ? <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-green-400" />}
            <span>{t.text}</span>
            <button type="button" onClick={() => dismissToast(t.id)} aria-label="Fechar aviso" className="-mr-1 p-0.5"><X className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
      {dialog && <Dialog key={dialog.id} d={dialog} />}
    </>
  );
}
