import { useTheme } from "../context/ThemeContext";
import { useSecurity } from "../context/SecurityContext";

function Topbar({ title, subtitle, socketStatus }) {
  const { theme, toggleTheme } = useTheme();
  const { securityLevel, setSecurityLevel, options } = useSecurity();

  return (
    <header className="topbar">
      <div>
        <h2>{title}</h2>
        <p>{subtitle}</p>
      </div>

      <div className="topbar__actions">
        <label className="topbar__select">
          <span>Security</span>
          <select value={securityLevel} onChange={(event) => setSecurityLevel(event.target.value)}>
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <span className={socketStatus ? "badge badge--success" : "badge badge--danger"}>
          {socketStatus ? "Socket Online" : "Socket Offline"}
        </span>
        <button type="button" className="theme-toggle" onClick={toggleTheme}>
          {theme === "dark" ? "Light Mode" : "Dark Mode"}
        </button>
      </div>
    </header>
  );
}

export default Topbar;
