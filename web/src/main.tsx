import "@fontsource-variable/inter";
import "@fontsource-variable/mona-sans";
import "@fontsource/jetbrains-mono/400.css";
import "./styles.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { Home } from "./pages/Home";
import { NotFound } from "./pages/NotFound";
import { Skeleton } from "./components/ui";

const Explorer = lazy(() => import("./pages/Explorer").then((m) => ({ default: m.Explorer })));
const Verify = lazy(() => import("./pages/Verify").then((m) => ({ default: m.Verify })));
const Proof = lazy(() => import("./pages/Proof").then((m) => ({ default: m.Proof })));

const page = (el: React.ReactNode) => (
  <Suspense
    fallback={
      <div className="page">
        <div className="wrap">
          <Skeleton lines={6} label="Loading page" />
        </div>
      </div>
    }
  >
    {el}
  </Suspense>
);

const queries = new QueryClient({ defaultOptions: { queries: { staleTime: 20_000, retry: 1, refetchOnWindowFocus: false } } });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queries}>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="explorer" element={page(<Explorer />)} />
            <Route path="verify" element={page(<Verify />)} />
            <Route path="proof" element={page(<Proof />)} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
