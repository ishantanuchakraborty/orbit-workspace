import { useLocation, useNavigate, useParams } from "react-router-dom";
import ItemDetailPanel from "../components/ItemDetailPanel";

export default function ContentItem() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { state } = useLocation();
  const raw = typeof state?.backTo === "string" ? state.backTo : "";
  const backTo = /^\/(?:content|files|archive|clients\/[a-z0-9]+)(?:\?[^#]*)?$/i.test(raw) ? raw : "/content";
  const backLabel = /^\/archive(?:\?|$)/.test(backTo) ? "Back to archive" : backTo.startsWith("/clients/") ? "Back to client" :
    /^\/files(?:\?|$)/.test(backTo) ? "Back to files" :
    typeof state?.backLabel === "string" && /^Back to (board|calendar|list)$/.test(state.backLabel)
      ? state.backLabel : "Back to content";
  if (!id) return <p className="text-sm text-neutral-500">No post given.</p>;
  return <ItemDetailPanel key={id} itemId={id} backLabel={backLabel} onBack={() => state?.returnViaHistory === true ? navigate(-1) : navigate(backTo, { replace: true })} />;
}
