import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

/** Goes to `to` when given, else to the previous page in the app, else (page opened directly) to the dashboard. */
export default function BackButton({ to, label = 'Back' }) {
  const navigate = useNavigate();
  const goBack = () => {
    if (to) navigate(to);
    else if (window.history.state?.idx > 0) navigate(-1);
    else navigate('/');
  };
  return (
    <button type="button" className="icon-btn icon-btn-sm" onClick={goBack} title={label} aria-label={label}>
      <ArrowLeft size={17} />
    </button>
  );
}
