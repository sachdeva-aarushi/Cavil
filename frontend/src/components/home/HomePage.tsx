import "./home.css";
import { body, display } from "./fonts";
import { Header } from "./Header";
import { Footer } from "./Footer";
import { Hero } from "./Hero";
import { Problem } from "./sections/Problem";
import { Approach } from "./sections/Approach";
import { Adversarial } from "./sections/Adversarial";
import { Workflow } from "./sections/Workflow";
import { Evidence } from "./sections/Evidence";
import { Experiment } from "./sections/Experiment";
import { HumanControl } from "./sections/HumanControl";
import { LocalModels } from "./sections/LocalModels";
import { Faq } from "./sections/Faq";
import { FinalCta } from "./sections/FinalCta";

export function HomePage() {
  return (
    <div className={`cavil-site min-h-screen ${display.variable} ${body.variable}`}>
      <Header />
      <main id="main">
        <Hero />
        <Problem />
        <Approach />
        <Adversarial />
        <Workflow />
        <Evidence />
        <Experiment />
        <HumanControl />
        <LocalModels />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
    </div>
  );
}
