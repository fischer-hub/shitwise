import React, {useState} from 'react';
import {format} from 'date-fns';

const inputContainerStyle = {marginTop: 8};

type DatePickerProps = {
  open?: boolean;
  date: Date;
  onConfirm?: (date: Date) => void;
  onCancel?: () => void;
};

function DateTimeInput({date, onConfirm, onCancel}: DatePickerProps) {
  const [value, setValue] = useState(() => format(date, "yyyy-MM-dd'T'HH:mm"));
  const selection = new Date(value);

  return (
    <div style={inputContainerStyle}>
      <input
        aria-label="Booking date and time"
        type="datetime-local"
        value={value}
        onChange={event => setValue(event.currentTarget.value)}
      />
      <div>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          disabled={!Number.isFinite(+selection)}
          onClick={() => onConfirm?.(selection)}>
          Set time
        </button>
      </div>
    </div>
  );
}

export default function DatePicker(props: DatePickerProps) {
  return props.open ? <DateTimeInput {...props} /> : null;
}
