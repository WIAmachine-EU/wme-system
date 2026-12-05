import { useEffect, useRef } from 'react';

/**
 * 리스트 페이지 엑셀식 틀 고정(Sticky Freeze Pane) 높이 동기화 훅
 * - 상단 네비게이션(.top-navbar, 금색 하단선 기준)의 실제 높이를 `--sticky-navbar-height`로 동기화
 * - 고정 툴바(.sticky-freeze-toolbar)의 실제 높이를 카드 컨테이너의 `--sticky-toolbar-height`로 동기화
 *   → 반응형 줄바꿈, 언어 전환(KO/EN), 브라우저 확대/축소 시에도 툴바와 테이블 헤더(thead) 사이 틈/겹침 없이 고정
 */
export function useStickyTableHeader(enabled = true) {
  const cardRef = useRef(null);
  const toolbarRef = useRef(null);

  useEffect(() => {
    if (!enabled) return;

    const updateOffsets = () => {
      const navbar = document.querySelector('.top-navbar');
      const navHeight = navbar ? navbar.getBoundingClientRect().height : 74;
      document.documentElement.style.setProperty('--sticky-navbar-height', `${navHeight}px`);

      if (cardRef.current) {
        const toolbarHeight = toolbarRef.current
          ? toolbarRef.current.getBoundingClientRect().height
          : 0;
        cardRef.current.style.setProperty('--sticky-toolbar-height', `${toolbarHeight}px`);
      }
    };

    updateOffsets();

    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateOffsets);
      const navbar = document.querySelector('.top-navbar');
      if (navbar) ro.observe(navbar);
      if (toolbarRef.current) ro.observe(toolbarRef.current);
    }

    window.addEventListener('resize', updateOffsets);

    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', updateOffsets);
    };
  }, [enabled]);

  return { cardRef, toolbarRef };
}
