import "@fontsource-variable/inter";
import "@fontsource-variable/mona-sans";
import "@fontsource/jetbrains-mono/400.css";
import "./styles.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { Explorer } from "./pages/Explorer";
import { Home } from "./pages/Home";
import { NotFound } from "./pages/NotFound";
import { Proof } from "./pages/Proof";
import { Verify } from "./pages/Verify";

const queries = new QueryClient({ defaultOptions: { queries: { staleTime: 20_000, retry: 1, refetchOnWindowFocus: false } } });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queries}>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="explorer" element={<Explorer />} />
            <Route path="verify" element={<Verify />} />
            <Route path="proof" element={<Proof />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
