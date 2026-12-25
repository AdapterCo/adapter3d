import { Component } from 'react';

// Um erro inesperado (ou um arquivo que não baixou) mostra esta tela em vez de
// uma página em branco.
export default class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-xl font-semibold">Esta página não carregou</h1>
        <p className="text-gray-600">Confira a internet e carregue de novo.</p>
        <button type="button" onClick={() => window.location.reload()} className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium">Carregar de novo</button>
      </div>
    );
  }
}
