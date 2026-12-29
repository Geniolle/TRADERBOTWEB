import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

const SIDEBAR_KEY = "tbw.sidebarHidden";
const RAIL_WIDTH = 56;

type AppPath = "/" | "/laboratorio" | "/aprendizado" | "/stage-tests";

type Props = {
  sectionLabel: string;
  activePath: AppPath;
  sidebarWidth?: number;
  sidebarBody?: ReactNode;
  mainPadding?: number;
  children: ReactNode;
};

function NavLink({
  href,
  label,
  active,
}: {
  href: AppPath;
  label: string;
  active: boolean;
}) {
  return (
    <a
      href={href}
      style={{
        display: "block",
        padding: "10px 12px",
        borderRadius: 10,
        textDecoration: "none",
        fontSize: 14,
        fontWeight: 600,
        color: active ? "#0f172a" : "#475569",
        background: active ? "#eef2ff" : "transparent",
        border: active ? "1px solid #c7d2fe" : "1px solid transparent",
      }}
    >
      {label}
    </a>
  );
}

function ToggleButton({
  onClick,
  label,
  icon,
  style,
}: {
  onClick: () => void;
  label: string;
  icon: string;
  style?: CSSProperties;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      style={{
        width: 36,
        height: 36,
        borderRadius: 8,
        border: "1px solid #dbe2ea",
        background: "#ffffff",
        color: "#0f172a",
        cursor: "pointer",
        fontSize: 18,
        lineHeight: 1,
        ...style,
      }}
    >
      {icon}
    </button>
  );
}

export default function AppShell({
  sectionLabel,
  activePath,
  sidebarWidth = 220,
  sidebarBody,
  mainPadding = 24,
  children,
}: Props) {
  const [hidden, setHidden] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === "1";
    } catch {
      // Sem localStorage: a barra começa visível.
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, hidden ? "1" : "0");
    } catch {
      // Sem localStorage: a escolha vale só nesta carga da página.
    }
  }, [hidden]);

  const toggle = () => setHidden((value) => !value);

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#f8fafc",
        fontFamily: "Arial, sans-serif",
      }}
    >
      <div
        className="app-shell"
        style={{
          display: "flex",
          minHeight: "100vh",
          alignItems: "stretch",
        }}
      >
        {hidden ? (
          <aside
            style={{
              width: RAIL_WIDTH,
              minWidth: RAIL_WIDTH,
              maxWidth: RAIL_WIDTH,
              borderRight: "1px solid #dbe2ea",
              background: "#ffffff",
              boxSizing: "border-box",
              display: "flex",
              justifyContent: "center",
              paddingTop: 12,
            }}
          >
            <ToggleButton onClick={toggle} label="Exibir barra lateral" icon="☰" />
          </aside>
        ) : (
          <aside
            style={{
              width: sidebarWidth,
              minWidth: sidebarWidth,
              maxWidth: sidebarWidth,
              borderRight: "1px solid #dbe2ea",
              background: "#ffffff",
              boxSizing: "border-box",
            }}
          >
            <div
              style={{
                position: "sticky",
                top: 0,
                height: "100vh",
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  position: "relative",
                  padding: "24px 20px 16px 20px",
                  borderBottom: "1px solid #eef2f7",
                }}
              >
                <ToggleButton
                  onClick={toggle}
                  label="Ocultar barra lateral"
                  icon="«"
                  style={{ position: "absolute", top: 12, right: 12, width: 32, height: 32, fontSize: 16 }}
                />
                <h1
                  style={{
                    margin: 0,
                    fontSize: 34,
                    fontWeight: 700,
                    color: "#0f172a",
                    lineHeight: 1.1,
                  }}
                >
                  Trader Bot
                </h1>
                <p
                  style={{
                    margin: "8px 0 0 0",
                    color: "#475569",
                    fontSize: 15,
                  }}
                >
                  {sectionLabel}
                </p>
              </div>

              <div
                style={{
                  padding: "12px 16px 0 16px",
                  display: "grid",
                  gap: 8,
                }}
              >
                <NavLink href="/" label="Dashboard" active={activePath === "/"} />
                <NavLink
                  href="/laboratorio"
                  label="Laboratório"
                  active={activePath === "/laboratorio"}
                />
                <NavLink
                  href="/aprendizado"
                  label="Aprendizado"
                  active={activePath === "/aprendizado"}
                />
              </div>

              {sidebarBody ? (
                <div
                  style={{
                    flex: 1,
                    overflowY: "auto",
                    padding: 16,
                    boxSizing: "border-box",
                  }}
                >
                  {sidebarBody}
                </div>
              ) : null}
            </div>
          </aside>
        )}

        <main
          style={{
            flex: 1,
            minWidth: 0,
            overflowY: "auto",
            boxSizing: "border-box",
            padding: mainPadding,
          }}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
