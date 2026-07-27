import React from "react";

/**
 * FormField — renders the correct input element based on the field definition.
 *
 * Props:
 *  field      - { name, label, type, required?, options? }  (from ACTIVITY_TYPES)
 *  value      - current value string
 *  onChange   - (name, value) => void
 *  showLabel  - whether to render the <label> (default true)
 *  className  - extra class on the wrapper div (default "input-field")
 */
function FormField({ field, value, onChange, showLabel = true, className = "input-field" }) {
  // Textarea fields and title-like text fields span both grid columns.
  const isWide =
    field.type === "textarea" ||
    (field.type === "text" && field.name.toLowerCase().includes("title"));

  const handleChange = (e) => onChange(field.name, e.target.value);

  const renderControl = () => {
    switch (field.type) {
      case "select":
        return (
          <select className="form-select" value={value} onChange={handleChange}>
            <option value="" disabled>
              Select…
            </option>
            {(field.options || []).map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        );

      case "textarea":
        return (
          <textarea
            className="form-textarea"
            value={value}
            onChange={handleChange}
            placeholder={`Enter ${field.label.toLowerCase()}`}
            rows={3}
            style={{ resize: "vertical" }}
          />
        );

      default:
        return (
          <input
            className="form-input"
            type={field.type}
            value={value}
            onChange={handleChange}
            min={field.type === "number" ? 0 : undefined}
            placeholder={`Enter ${field.label.toLowerCase()}`}
          />
        );
    }
  };

  return (
    <div
      className={className}
      style={isWide ? { gridColumn: "1 / -1" } : {}}
    >
      {showLabel && (
        <label className="form-group-label">
          {field.label}
          {field.required && (
            <span style={{ color: "var(--color-error)", marginLeft: "4px" }}>*</span>
          )}
        </label>
      )}
      {renderControl()}
    </div>
  );
}

export default FormField;
