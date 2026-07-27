import React from "react";
import PropTypes from "prop-types";
import "./Form.css";

const Input = ({
  type,
  label,
  placeholder,
  value,
  onChange,
  disabled = false,
  error = false,
  success = false,
  helperText,
  className,
  ...props
}) => {
  return (
    <div className="form-group">
      {label && <label className="form-group-label">{label}</label>}
      <input
        type={type}
        className={`form-input ${className} ${error ? "error" : ""} ${success ? "success" : ""}`}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        disabled={disabled}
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

Input.propTypes = {
  type: PropTypes.string,
  label: PropTypes.string,
  placeholder: PropTypes.string,
  value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  onChange: PropTypes.func,
  disabled: PropTypes.bool,
  error: PropTypes.bool,
  success: PropTypes.bool,
  helperText: PropTypes.string,
  className: PropTypes.string,
};

Input.defaultProps = {
  type: "text",
  label: "",
  placeholder: "",
  value: "",
  onChange: () => {},
  disabled: false,
  error: false,
  success: false,
  helperText: "",
  className: "",
};

export default React.memo(Input);