import { lazy, StrictMode, Suspense, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from "react-router";
import { Toaster } from "@/components/toaster";
import { PageSkeleton } from "@/lib/data";
import { setNavigate } from "@/lib/store";
import Landing from "@/pages/landing";
import { DashboardLayout } from "@/pages/layout";
import LoginPage from "@/pages/login";
import NotFound from "@/pages/not-found";
import "./styles.css";

// pages load on demand (charts and big forms stay out of the first download)
const AnalyticsPage = lazy(() => import("@/pages/analytics"));
const AreasPage = lazy(() => import("@/pages/areas"));
const BroadcastsPage = lazy(() => import("@/pages/broadcasts"));
const Catalog = lazy(() => import("@/pages/catalog"));
const DashboardPage = lazy(() => import("@/pages/dashboard"));
const FarmerPage = lazy(() => import("@/pages/farmer-detail"));
const FarmersPage = lazy(() => import("@/pages/farmers"));
const KnowledgePage = lazy(() => import("@/pages/knowledge"));
const LedgerPage = lazy(() => import("@/pages/ledger"));
const OrderPage = lazy(() => import("@/pages/order-detail"));
const OrdersPage = lazy(() => import("@/pages/orders"));
const PaymentsPage = lazy(() => import("@/pages/payments"));
const ProductsPage = lazy(() => import("@/pages/products"));
const RationRulesPage = lazy(() => import("@/pages/ration-rules"));
const RemindersPage = lazy(() => import("@/pages/reminders"));
const SearchTester = lazy(() => import("@/pages/search-tester"));
const SettingsPage = lazy(() => import("@/pages/settings"));
const Track = lazy(() => import("@/pages/track"));
const WhatsAppPage = lazy(() => import("@/pages/whatsapp"));
const WorkflowRunsPage = lazy(() => import("@/pages/workflow-runs"));

/** Lets non-component code (form actions) navigate with the router. */
function NavigateBridge() {
  const navigate = useNavigate();
  useEffect(() => {
    setNavigate(navigate);
  }, [navigate]);
  return null;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <NavigateBridge />
      <Suspense fallback={<div className="mx-auto max-w-7xl px-4 py-8"><PageSkeleton /></div>}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/catalog/:dealerSlug" element={<Catalog />} />
        <Route path="/track/:publicToken" element={<Track />} />
        <Route path="/login" element={<LoginPage />} />
        <Route element={<DashboardLayout />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/orders" element={<OrdersPage />} />
          <Route path="/orders/:id" element={<OrderPage />} />
          <Route path="/payments" element={<PaymentsPage />} />
          <Route path="/ledger" element={<LedgerPage />} />
          <Route path="/farmers" element={<FarmersPage />} />
          <Route path="/farmers/:id" element={<FarmerPage />} />
          <Route path="/products" element={<ProductsPage />} />
          <Route path="/knowledge" element={<KnowledgePage />} />
          <Route path="/search-tester" element={<SearchTester />} />
          <Route path="/ration-rules" element={<RationRulesPage />} />
          <Route path="/reminders" element={<RemindersPage />} />
          <Route path="/broadcasts" element={<BroadcastsPage />} />
          <Route path="/areas" element={<AreasPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/settings/whatsapp" element={<WhatsAppPage />} />
          <Route path="/settings/workflows" element={<WorkflowRunsPage />} />
        </Route>
        <Route path="/home" element={<Navigate to="/" replace />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      </Suspense>
      <Toaster />
    </BrowserRouter>
  </StrictMode>,
);
