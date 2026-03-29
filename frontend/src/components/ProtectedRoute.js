import React from "react";
import { Navigate } from "react-router-dom";

/**
 * ProtectedRoute — Wraps children with role-based access control.
 * If not logged in → redirect to /login
 * If logged in but wrong role → redirect to /access-denied
 */
function ProtectedRoute({ children, allowedRoles }) {
  const token = localStorage.getItem("authToken");
  let user = null;
  try {
    user = JSON.parse(localStorage.getItem("authUser") || "null");
  } catch { user = null; }

  if (!token || !user) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to="/access-denied" replace />;
  }

  return children;
}

export default ProtectedRoute;
