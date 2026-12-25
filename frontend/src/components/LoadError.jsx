// Falha passageira (sem internet, servidor reiniciando): deixa tentar de novo.
export default function LoadError({ text, onRetry }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-6" role="alert">
      <div className="text-center max-w-sm">
        <h1 className="text-xl font-semibold text-gray-800">{text}</h1>
        <p className="text-gray-600 mt-2 text-sm">Confira a internet e tente de novo em instantes.</p>
        <button type="button" onClick={onRetry} className="mt-5 px-5 py-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold">Tentar de novo</button>
      </div>
    </div>
  );
}
