import { useState, useEffect, useCallback } from "react";

/**
 * useToast — lightweight toast notification hook.
 *
 * Returns:
 *  toast      - { message: string, type: "success" | "error" | "" }
 *  showToast  - (message, type?) => void
 *
 * The toast auto-dismisses after 3 seconds.
 */
function useToast() {
  const [toast, setToast] = useState({ message: "", type: "" });

  // Auto-dismiss after 3 s whenever a new message arrives.
  useEffect(() => {
    if (!toast.message) return;
    const timer = setTimeout(() => setToast({ message: "", type: "" }), 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  /**
   * Display a toast notification.
   * @param {string} message
   * @param {"success"|"error"} [type="success"]
   */
  const showToast = useCallback((message, type = "success") => {
    setToast({ message, type });
  }, []);

  return { toast, showToast };
}

export default useToast;
