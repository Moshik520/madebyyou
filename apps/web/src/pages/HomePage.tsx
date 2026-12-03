import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Hero } from '../components/Hero';
import { HowItWorks } from '../components/HowItWorks';
import { Products } from '../components/Products';

export function HomePage() {
  const { hash, key } = useLocation();

  // The router changes the address but does not scroll, so the navbar's
  // "/#products" and "/#how" links scroll here. `key` changes on every click,
  // so clicking the same link again scrolls back to it.
  useEffect(() => {
    if (!hash) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth' });
  }, [hash, key]);

  return (
    <>
      <Hero />
      <HowItWorks />
      <Products />
    </>
  );
}
