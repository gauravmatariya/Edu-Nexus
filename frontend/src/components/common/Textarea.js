import React from "react";
import PropTypes from "prop-types";
import "./Form.css";

const Textarea = ({
  label,
  placeholder,
  value,
  onChange,
  disabled = false,
  error = false,
  success = false,
  helperText,
  rows = 4,
  className,
  ...props
}) => {
  return (
    <div className="form-group">
      {label && <label className="form-group-label">{label}</label>}
      <textarea
        className={`form-textarea ${className} ${error ? "error" : ""} ${success ? "success" : ""}`}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        disabled={disabled}
        rows={rows}
        ...props
      />
      {helperText && (
        <p className={`form-helper-text ${error ? "error" : success ? "success" : ""}`}>
          {helperText}
        </p>
      )}
    </div>
  );
};

Textarea.propTypes = {
  label: PropTypes.string,
  placeholder: PropTypes.string,
  value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  onChange: PropTypes.func,
  disabled: PropTypes.bool,
  error: PropTypes.bool,
  success: PropTypes.bool,
  helperText: PropTypes.string,
  rows: PropTypes.number,
  className: PropTypes.string,
};

Textarea.defaultProps = {
  label: "",
  placeholder: "",
  value: "",
  onChange: () => {},
  disabled: false,
  error: false,
  success: false,
  helperText: "",
  rows: 4,
  className: "",
};

export default Textarea;