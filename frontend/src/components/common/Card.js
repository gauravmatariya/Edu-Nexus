import React from "react";
import "./Card.css";

const Card = ({
  children,
  className = "",
  variant = "elevated", // basic, elevated, floating, glass
  imageSrc,
  imageAlt,
  title,
  actions,
  ...props
}) => {
  const baseClasses = "card";
  const variantClasses = `card-${variant}`;

  return (
    <div
      className={`${baseClasses} ${variantClasses} ${className}`}
      {...props}
    >
      {imageSrc && (
        <div className="card-image">
          <img src={imageSrc} alt={imageAlt} />
        </div>
      )}
      {title && (
        <div className="card-title">
          <h3>{title}</h3>
        </div>
      )}
      <div className="card-content">{children}</div>
      {actions && (
        <div className="card-actions">
          {actions}
        </div>
      )}
    </div>
  );
};

export default Card;