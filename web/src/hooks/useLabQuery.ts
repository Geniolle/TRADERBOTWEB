import { useEffect, useState } from "react";

import { fetchLab } from "../services/labApi";

type State<T> = { path: string | null; data: T | null; error: string };

/** Busca no laboratório. Mantém o dado anterior na tela enquanto o novo carrega. */
export default function useLabQuery<T>(path: string | null, refreshMs = 0) {
  const [state, setState] = useState<State<T>>({
    path: null,
    data: null,
    error: "",
  });

  useEffect(() => {
    if (path === null) return;
    const controller = new AbortController();
    let timer: number | undefined;

    const load = async () => {
      try {
        const data = await fetchLab<T>(path, controller.signal);
        setState({ path, data, error: "" });
      } catch (error) {
        if (controller.signal.aborted) return;
        const message =
          error instanceof Error ? error.message : "Falha ao carregar.";
        // Numa atualização periódica, mantém o último dado bom do mesmo pedido.
        setState((previous) => ({
          path,
          data: previous.path === path ? previous.data : null,
          error: message,
        }));
      }
      if (refreshMs > 0 && !controller.signal.aborted) {
        timer = window.setTimeout(() => void load(), refreshMs);
      }
    };

    void load();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [path, refreshMs]);

  return {
    data: path === null ? null : state.data,
    error: state.path === path ? state.error : "",
    loading: path !== null && state.path !== path,
    /** O dado na tela é deste pedido, não do anterior. */
    fresh: state.path === path,
  };
}
