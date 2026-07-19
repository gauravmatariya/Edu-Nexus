import React from "react";
import PropTypes from "prop-types";
import "./Form.css";

const Form = ({ children, className, ...props }) => {
  return (
    <form className={`${className} form`} {...props}>
      {children}
    </form>
  );
};

Form.propTypes = {
  children: PropTypes.node,
  className: PropTypes.string,
};

Form.defaultProps = {
  className: "",
};

export default Form;