import React from "react";
import PropTypes from "prop-types";
import "./Form.css";

const Select = ({
  label,
  options, // array of { value, label }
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
      <select
        className={`form-select ${className} ${error ? "error" : ""} ${success ? "success" : ""}`}
        value={value}
        onChange={onChange}
        disabled={disabled}
        ...props
      >
        <option value="">Select an option</option>
        {options.map(option => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {helperText && (
        <p className={`form-helper-text ${error ? "error" : success ? "success" : ""}`}>
          {helperText}
        </p>
      )}
    </div>
  );
};

Select.propTypes = {
  label: PropTypes.string,
  options: PropTypes.arrayOf(
    PropTypes.shape({
      value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
      label: PropTypes.string.isRequired,
    })
  ),
  value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  onChange: PropTypes.func,
  disabled: PropTypes.bool,
  error: PropTypes.bool,
  success: PropTypes.bool,
  helperText: PropTypes.string,
  className: PropTypes.string,
};

Select.defaultProps = {
  label: "",
  options: [],
  value: "",
  onChange: () => {},
  disabled: false,
  error: false,
  success: false,
  helperText: "",
  className: "",
};

export default Select;