import { Hotel } from "lucide-react";

export default function Brand({
  operations = false,
}: {
  operations?: boolean;
}) {
  return (
    <span className="brand">
      <span className="brand-mark">
        <Hotel size={23} strokeWidth={1.5} aria-hidden="true" />
      </span>
      <span>
        <span className="brand-name">
          {operations ? "HotelVoice" : "Grand Haven"}
          {operations && <span className="brand-ai"> AI</span>}
        </span>
        <span className="brand-caption">
          {operations ? "HOSPITALITY OPERATIONS" : "HOTEL & IN-ROOM DINING"}
        </span>
      </span>
    </span>
  );
}
