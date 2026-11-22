import React, { useState, useEffect } from 'react';
import { View, StyleSheet, Text } from 'react-native';

type DatePickerProps = {
  open?: boolean;
  date?: Date;
  mode?: string;
  onConfirm?: (date: Date) => void;
  onCancel?: () => void;
  modal?: boolean;
};

const toDateLocalValue = (date: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    date.getFullYear() +
    '-' +
    pad(date.getMonth() + 1) +
    '-' +
    pad(date.getDate()) +
    'T' +
    pad(date.getHours()) +
    ':' +
    pad(date.getMinutes())
  );
};

const DatePicker = (props: DatePickerProps) => {
  const { open, date, onConfirm, onCancel } = props;
  const [value, setValue] = useState<string>(date ? toDateLocalValue(date) : '');

  useEffect(() => {
    setValue(date ? toDateLocalValue(date) : '');
  }, [date]);

  if (!open) {
    return null;
  }

  return (
    <View style={styles.datePickerContainer}>
      <input
        style={styles.datePickerInput}
        type="datetime-local"
        value={value}
        onChange={(e) => {
          const newValue = e.target.value;
          setValue(newValue);
          if (newValue && onConfirm) {
            onConfirm(new Date(newValue));
          }
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  datePickerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  datePickerInput: {
    width: '100%',
    backgroundColor: '#b7a1d4',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
    color: 'black',
    fontSize: 16,
  },
});

export default DatePicker;

