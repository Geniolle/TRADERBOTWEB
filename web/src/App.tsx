import { useEffect, useMemo, useState } from "react";

import DashboardPage from "./pages/DashboardPage";
import LaboratorioPage from "./pages/LaboratorioPage";
import StageTestsPage from "./pages/StageTestsPage";

function getCurrentPathname(): string {
  if (typeof window === "undefined") return "/";
  return window.location.pathname || "/";
}

function App() {
  const [pathname, setPathname] = useState<string>(() => getCurrentPathname());

  useEffect(() => {
    const handleLocationChange = () => {
      setPathname(getCurrentPathname());
    };

    window.addEventListener("popstate", handleLocationChange);
    window.addEventListener("hashchange", handleLocationChange);

    return () => {
      window.removeEventListener("popstate", handleLocationChange);
      window.removeEventListener("hashchange", handleLocationChange);
    };
  }, []);

  const normalizedPathname = useMemo(() => {
    if (pathname === "/stage-tests" || pathname === "/laboratorio") return pathname;
    return "/";
  }, [pathname]);

  if (normalizedPathname === "/laboratorio") return <LaboratorioPage />;
  if (normalizedPathname === "/stage-tests") return <StageTestsPage />;
  return <DashboardPage />;
}

export default App;
