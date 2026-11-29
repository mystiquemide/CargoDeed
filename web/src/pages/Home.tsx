import { Footer } from "../components/Footer";
import { Hero } from "./landing/Hero";
import { BeforeAfter, ClosingCta, Faq, Numbers, ProductRows, ThreeSteps, TrustStrip, WhatChanges } from "./landing/Sections";

export function Home() {
  return (
    <>
      <Hero />
      <TrustStrip />
      <BeforeAfter />
      <ThreeSteps />
      <ProductRows />
      <WhatChanges />
      <Numbers />
      <Faq />
      <ClosingCta />
      <Footer />
    </>
  );
}
