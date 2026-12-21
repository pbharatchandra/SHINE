import React from 'react';
import { StoreProvider, useStore } from './context/StoreContext.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import LoadingOverlay from './components/LoadingOverlay.jsx';
import Header from './components/Header.jsx';
import HeroSection from './components/HeroSection.jsx';
import TrendingSection from './components/TrendingSection.jsx';
import CatalogView from './components/CatalogView.jsx';
import ProductDetailView from './components/ProductDetailView.jsx';
import CartDrawer from './components/CartDrawer.jsx';
import CheckoutView from './components/CheckoutView.jsx';
import AuthLogin from './components/AuthLogin.jsx';
import RegisterPage from './components/RegisterPage.jsx';
import PersonalCenter from './components/PersonalCenter.jsx';
import SellerPortal from './components/SellerPortal.jsx';
import ChatbotDrawer from './components/ChatbotDrawer.jsx';
import NeedHelpButton from './components/NeedHelpButton.jsx';
import Footer from './components/Footer.jsx';
import ToastContainer from './components/ToastContainer.jsx';
import GlitterCursorOverlay from './components/GlitterCursorOverlay.jsx';
import GuidedTour from './components/GuidedTour.jsx';
import MobileBottomNav from './components/MobileBottomNav.jsx';
import MobileCategoriesView from './components/MobileCategoriesView.jsx';

function ShineShell() {
  const { view, seller, sessionReady } = useStore();

  const renderMain = () => {
    switch (view) {
      case 'categories':
        return <MobileCategoriesView />;
      case 'catalog':
        return <CatalogView />;
      case 'product':
        return <ProductDetailView />;
      case 'checkout':
        return sessionReady ? <CheckoutView /> : null;
      case 'customer-login':
        return <AuthLogin key="customer-login" role="customer" />;
      case 'register':
        return <RegisterPage />;
      case 'seller-login':
        return <AuthLogin key="seller-login" role="seller" />;
      case 'account':
        return sessionReady ? <PersonalCenter /> : null;
      case 'seller':
        if (!sessionReady) return null;
        return seller?.role === 'seller' ? <SellerPortal /> : <AuthLogin key="seller-login-gate" role="seller" />;
      case 'home':
      default:
        return (
          <>
            <HeroSection />
            <TrendingSection />
          </>
        );
    }
  };

  const hasBottomNav = view !== 'seller' && view !== 'seller-login';

  return (
    <div id="top" className={`min-h-screen flex flex-col bg-white text-neutral-950 ${hasBottomNav ? 'pb-[58px] md:pb-0' : ''}`}>
      <LoadingOverlay />
      <Header />
      <main className="flex-1">{renderMain()}</main>
      {view !== 'seller' && view !== 'categories' && <Footer />}
      <CartDrawer />
      <ChatbotDrawer />
      <NeedHelpButton />
      <ToastContainer />
      <GlitterCursorOverlay />
      <GuidedTour />
      <MobileBottomNav />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StoreProvider>
        <ShineShell />
      </StoreProvider>
    </ErrorBoundary>
  );
}
