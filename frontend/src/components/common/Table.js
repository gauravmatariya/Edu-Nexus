import React, { useState } from "react";
import PropTypes from "prop-types";
import "./Table.css";

const Table = ({
  children,
  className,
  striped = false,
  bordered = false,
  hover = false,
  size = "medium", // small, medium, large
  ...props
}) => {
  return (
    <table className={`table ${className} ${striped ? "table-striped" : ""} ${bordered ? "table-bordered" : ""} ${hover ? "table-hover" : ""} table-${size}`} {...props}>
      {children}
    </table>
  );
};

Table.propTypes = {
  children: PropTypes.node,
  className: PropTypes.string,
  striped: PropTypes.bool,
  bordered: PropTypes.bool,
  hover: PropTypes.bool,
  size: PropTypes.oneOf(["small", "medium", "large"]),
};

Table.defaultProps = {
  className: "",
  striped: false,
  bordered: false,
  hover: false,
  size: "medium",
};

// Sub-components
Table.Header = ({ children, className, ...props }) => (
  <thead className={`${className} table-thead`} {...props}>
    {children}
  </thead>
);
Table.Header.displayName = "Table.Header";

Table.Body = ({ children, className, ...props }) => (
  <tbody className={`${className} table-tbody`} {...props}>
    {children}
  </tbody>
);
Table.Body.displayName = "Table.Body";

Table.Row = ({ children, className, ...props }) => (
  <tr className={`${className} table-tr`} {...props}>
    {children}
  </tr>
);
Table.Row.displayName = "Table.Row";

Table.Cell = ({ children, className, ...props }) => (
  <td className={`${className} table-td`} {...props}>
    {children}
  </td>
);
Table.Cell.displayName = "Table.Cell";

export default React.memo(Table);