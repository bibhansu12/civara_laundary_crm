import { useState } from 'react';
import { Modal } from './Modal';
import { Field, Toggle } from './ui';

const OTHER = '__other__';

/**
 * Generic create/edit form.
 * fields: [{ key, label, type: text|number|select|date|time|textarea|toggle|email|tel,
 *            options: [{value,label}] | string[], otherOption: label of a last choice that lets
 *            the user type a value not in the list, required, span: 2, hint, placeholder, min, step }]
 * onSubmit(values) may return an error string (keeps the dialog open) or nothing.
 */
export default function FormModal({ title, subtitle, fields, initial = {}, submitLabel = 'Save', onSubmit, onClose, size = 'md' }) {
  const [values, setValues] = useState(() => {
    const v = {};
    fields.forEach((f) => {
      v[f.key] = initial[f.key] ?? (f.type === 'toggle' ? false : f.default ?? '');
    });
    return v;
  });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [typing, setTyping] = useState({}); // select fields where "other" is chosen

  const set = (key, value) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
    setFormError('');
  };

  const submit = (e) => {
    e.preventDefault();
    const next = {};
    fields.forEach((f) => {
      const v = values[f.key];
      if (f.required && (v === '' || v === null || v === undefined)) next[f.key] = `${f.label.replace(' *', '')} is required.`;
      if (f.type === 'number' && v !== '' && Number.isNaN(Number(v))) next[f.key] = 'Enter a number.';
      if (f.type === 'number' && v !== '' && f.min !== undefined && Number(v) < f.min) next[f.key] = `Must be at least ${f.min}.`;
    });
    setErrors(next);
    if (Object.keys(next).length) return;
    const out = { ...values };
    fields.forEach((f) => {
      if (f.type === 'number' && out[f.key] !== '') out[f.key] = Number(out[f.key]);
      if (typeof out[f.key] === 'string' && f.type !== 'textarea' && f.type !== 'password') out[f.key] = out[f.key].trim();
    });
    const err = onSubmit(out);
    if (err) {
      setFormError(err);
      return;
    }
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      size={size}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" form="entity-form" className="btn btn-primary">{submitLabel}</button>
        </>
      }
    >
      <form id="entity-form" className="form-grid" onSubmit={submit} noValidate>
        {fields.map((f) => {
          const id = `f-${f.key}`;
          const common = { id, value: values[f.key], onChange: (e) => set(f.key, e.target.value), placeholder: f.placeholder };
          let control;
          if (f.type === 'toggle') {
            control = <Toggle checked={values[f.key]} onChange={(v) => set(f.key, v)} label={f.label} description={f.hint} />;
            return <div key={f.key} className={f.span === 2 ? 'span-2' : ''}>{control}</div>;
          }
          if (f.type === 'select') {
            const pick = (e) => {
              const other = e.target.value === OTHER;
              setTyping((t) => ({ ...t, [f.key]: other }));
              set(f.key, other ? '' : e.target.value);
            };
            const select = (
              <select className="input" {...common} value={typing[f.key] ? OTHER : values[f.key]} onChange={pick}>
                {f.placeholderOption && <option value="">{f.placeholderOption}</option>}
                {f.options.map((o) => {
                  const opt = typeof o === 'string' ? { value: o, label: o } : o;
                  return <option key={opt.value} value={opt.value}>{opt.label}</option>;
                })}
                {f.otherOption && <option value={OTHER}>{f.otherOption}</option>}
              </select>
            );
            control = typing[f.key] ? (
              <div className="form-stack">
                {select}
                <input className="input" {...common} id={`${id}-other`} aria-label={f.label.replace(' *', '')} maxLength={f.maxLength} autoFocus />
              </div>
            ) : select;
          } else if (f.type === 'textarea') {
            control = <textarea className="input textarea" rows={f.rows ?? 3} {...common} />;
          } else {
            control = <input className="input" type={f.type ?? 'text'} min={f.min} step={f.step} {...common} />;
          }
          return (
            <Field key={f.key} label={f.label} htmlFor={id} error={errors[f.key]} hint={f.hint} className={f.span === 2 ? 'span-2' : ''}>
              {control}
            </Field>
          );
        })}
        {formError && <div className="form-error span-2" role="alert">{formError}</div>}
      </form>
    </Modal>
  );
}
