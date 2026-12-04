import { useLocation } from 'react-router-dom';
import Header from '../components/Header';
import Footer from '../components/Footer';
import ChatWidget from '../components/ChatWidget';

// Hide the public chat widget on admin pages — admins don't need it
const ADMIN_PREFIX = '/admin';

const MainLayout = ({ children }) => {
  const { pathname } = useLocation();
  const isAdmin = pathname.startsWith(ADMIN_PREFIX);

  return (
    <>
      <Header />
      <main className="min-h-screen">{children}</main>
      <Footer />
      {!isAdmin && <ChatWidget />}
    </>
  );
};

export default MainLayout;
