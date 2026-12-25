import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, matchPath, useLocation } from 'react-router-dom';
import FeedbackHost from './components/FeedbackHost';
import ErrorBoundary from './components/ErrorBoundary';
import PublicCard from './pages/PublicCard';
import TagRedirect from './pages/TagRedirect';
import { setRouteMeta } from './services/pageMeta';

// O perfil público é o que mais abre, quase sempre no 4G: só ele vai no
// arquivo principal. As outras páginas baixam quando são abertas.
const PAGES = {
  '/': lazy(() => import('./pages/Landing')),
  '/login': lazy(() => import('./pages/Login')),
  '/register': lazy(() => import('./pages/Register')),
  '/admin': lazy(() => import('./pages/Admin')),
  '/esqueci-senha': lazy(() => import('./pages/ForgotPassword')),
  '/redefinir-senha': lazy(() => import('./pages/ResetPassword')),
  '/confirmar-email': lazy(() => import('./pages/ConfirmEmail')),
  '/termos': lazy(() => import('./pages/Terms')),
  '/privacidade': lazy(() => import('./pages/Privacy')),
  '/assinar': lazy(() => import('./pages/Subscribe')),
  '/gestao': lazy(() => import('./pages/Gestao'))
};

const Loading = () => <div className="min-h-screen flex items-center justify-center text-gray-600" role="status">Carregando...</div>;

// No perfil (/link), quem define título e descrição é o PublicCard.
function RouteMeta() {
  const { pathname } = useLocation();
  useEffect(() => {
    const known = Object.keys(PAGES).some(path => matchPath(path, pathname)) || matchPath('/tag/:id', pathname);
    if (known) setRouteMeta(pathname);
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <ErrorBoundary>
      <Router>
        <RouteMeta />
        <Suspense fallback={<Loading />}>
          <Routes>
            {Object.entries(PAGES).map(([path, Page]) => <Route key={path} path={path} element={<Page />} />)}
            <Route path="/tag/:id" element={<TagRedirect />} />
            <Route path="/:slug" element={<PublicCard />} />
          </Routes>
        </Suspense>
      </Router>
      <FeedbackHost />
    </ErrorBoundary>
  );
}
