import Link from "next/link";
import {
  ArrowDown,
  ArrowUpRight,
  Check,
  ChefHat,
  MessageCircle,
  Phone,
  UtensilsCrossed,
} from "lucide-react";
import Brand from "@/components/Brand";
import ElevenLabsWidget from "@/components/ElevenLabsWidget";
import GuestMenu from "@/components/GuestMenu";

export default function GuestRoomServicePage() {
  return (
    <div className="guest-page">
      <header className="guest-header">
        <div className="guest-container header-inner">
          <Link href="/" aria-label="Grand Haven Hotel home">
            <Brand />
          </Link>
          <nav aria-label="Main navigation">
            <a href="#menu">Dining menu</a>
            <a href="#how-it-works" className="desktop-link">
              How to order
            </a>
            <Link href="/kitchen" className="staff-link">
              <ChefHat size={17} />
              Staff portal
              <ArrowUpRight size={14} />
            </Link>
          </nav>
        </div>
      </header>
      <main id="main-content">
        <div className="guest-container">
          <section className="guest-hero">
            <div className="hero-copy">
              <p className="eyebrow">
                <span className="gold-line" />
                MAKE YOURSELF AT HOME
              </p>
              <h1>
                Room service,
                <br />
                just a conversation <em>away.</em>
              </h1>
              <p className="hero-description">
                Good food, delivered to your door. Tell James, our AI dining
                assistant, what you&apos;re craving. We&apos;ll take it from
                there.
              </p>
              <div className="hero-actions">
                <a href="#voice" className="button primary">
                  <Phone size={18} />
                  Call Room Service
                </a>
                <a href="#menu" className="text-link">
                  Explore the menu <ArrowDown size={17} />
                </a>
              </div>
              <div className="hero-assurances">
                <span>
                  <Check size={17} />
                  Menu-based pricing
                </span>
                <span>
                  <Check size={17} />
                  Confirmed by you
                </span>
              </div>
              <div className="sample-order">
                <MessageCircle size={21} strokeWidth={1.5} />
                <div>
                  <span>IT&apos;S AS SIMPLE AS SAYING</span>
                  <p>“I&apos;d like a chicken burger and a drink, please.”</p>
                </div>
              </div>
            </div>
            <ElevenLabsWidget
              agentId={process.env.NEXT_PUBLIC_ELEVENLABS_AGENT_ID}
            />
          </section>
          <section
            id="how-it-works"
            className="how-it-works section-anchor"
            aria-label="How to order"
          >
            <div className="how-intro">
              <UtensilsCrossed size={23} strokeWidth={1.5} />
              <h2>
                A little conversation.
                <br />A lovely meal.
              </h2>
            </div>
            {[
              {
                title: "Tell us your order",
                text: "Share your dishes, quantities, and any special requests.",
              },
              {
                title: "Share your room",
                text: "Tell James where to deliver your meal.",
              },
              {
                title: "Confirm & relax",
                text: "Check your order and total before it goes to the kitchen.",
              },
            ].map((step, i) => (
              <div className="how-step" key={step.title}>
                <span className="step-number">0{i + 1}</span>
                <div>
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                </div>
              </div>
            ))}
          </section>
          <GuestMenu />
          <aside className="dietary-note">
            <ChefHat size={24} strokeWidth={1.5} />
            <div>
              <h2>A note on dietary requirements</h2>
              <p>
                Tell James about your preferences and special requests. For food
                allergies, please speak with hotel staff before ordering.
              </p>
            </div>
          </aside>
        </div>
      </main>
      <footer className="guest-footer guest-container">
        <Brand />
        <p>Thoughtfully served. Comfortably yours.</p>
        <span>Powered by HotelVoice AI</span>
      </footer>
    </div>
  );
}
