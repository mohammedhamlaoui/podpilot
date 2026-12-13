import Icon from "./Icon";

export default function TeePublicTabs({ activeTab, onSelect }) {
  return (
    <div className="tp-tab-bar">
      {["Info", "Colors", "Products"].map((tab) => (
        <button
          key={tab}
          type="button"
          className={`tp-tab${activeTab === tab ? " active" : ""}`}
          aria-current={activeTab === tab ? "page" : undefined}
          onClick={() => onSelect(tab)}
        >
          <Icon name={{ Info: "edit", Colors: "palette", Products: "designs" }[tab]} />
          {tab}
        </button>
      ))}
    </div>
  );
}
