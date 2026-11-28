import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Grand Haven Hotel | HotelVoice AI In-Room Dining",
  description:
    "Luxury voice-powered in-room dining concierge and live kitchen dashboard powered by HotelVoice AI and ElevenLabs Agents.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
