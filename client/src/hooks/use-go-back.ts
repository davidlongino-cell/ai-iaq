import { useCallback, useRef, useEffect } from "react";
import { useLocation } from "wouter";

let navCount = 0;

export function useGoBack(fallback: string = "/") {
  const [, navigate] = useLocation();
  const mountNav = useRef(navCount);

  useEffect(() => {
    navCount++;
    mountNav.current = navCount;
  }, []);

  const goBack = useCallback(() => {
    if (navCount > mountNav.current) {
      window.history.back();
    } else {
      navigate(fallback);
    }
  }, [fallback, navigate]);

  return goBack;
}
