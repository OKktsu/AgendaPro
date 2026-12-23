import React from 'react';
import { BrandMark } from '../common/Brand.js';
import { MenuIcon } from '../common/Icons.js';

interface HeaderProps {
  onOpenMobileMenu: () => void;
  title?: string;
}

/** Barra superior do celular; no computador o menu lateral já mostra tudo. */
export const Header: React.FC<HeaderProps> = ({ onOpenMobileMenu, title }) => (
  <header className="app-header">
    <button
      type="button"
      className="header-mobile-toggle"
      onClick={onOpenMobileMenu}
      aria-label="Abrir menu de navegação"
    >
      <MenuIcon size={24} />
    </button>
    {title && <span className="header-title">{title}</span>}
    <BrandMark size={32} />
  </header>
);
