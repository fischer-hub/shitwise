import React, {useRef, useState} from 'react';
import {Modal, Pressable, StyleSheet, Text, View} from 'react-native';
import DatePicker from 'react-native-date-picker';
import {format} from 'date-fns';
import {Booking} from '../bookings';

const renderDate = (date: Date | undefined, title: string) => {
  if (!date) {
    return title;
  } else {
    return format(date, 'dd.MM.yy - HH:mm');
  }
};

type Props = {
  name: string;
  onSave: (booking: Booking) => Promise<void>;
};

const AddShitBtnComponent = ({name, onSave}: Props) => {
  const [modalVisible, setModalVisible] = useState(false);
  const [begin, setDateBegin] = useState<Date>();
  const [end, setDateEnd] = useState<Date>();
  const [open1, setOpen1] = useState(false);
  const [open2, setOpen2] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const pendingSave = useRef(false);

  const closeModal = () => {
    if (!pendingSave.current) {
      setModalVisible(false);
      setOpen1(false);
      setOpen2(false);
    }
  };

  const confirmBooking = async () => {
    if (pendingSave.current) {
      return;
    }
    if (!begin || !end || !Number.isFinite(+begin) || !Number.isFinite(+end)) {
      setSaveError('Choose a start and end time.');
      return;
    }
    if (end <= begin) {
      setSaveError('The end time must be after the start time.');
      return;
    }

    pendingSave.current = true;
    setSaving(true);
    setSaveError('');
    try {
      await onSave({dateBegin: begin, dateEnd: end, name});
      setModalVisible(false);
      setOpen1(false);
      setOpen2(false);
    } catch (error) {
      const detail =
        error instanceof Error ? error.message : 'Please try again.';
      setSaveError(`Could not save booking. ${detail}`);
    } finally {
      pendingSave.current = false;
      setSaving(false);
    }
  };

  return (
    <View>
      <Modal
        animationType="fade"
        transparent={true}
        visible={modalVisible}
        onRequestClose={closeModal}>
        <View style={styles.modalOverlay}>
          <Pressable
            accessibilityLabel="Close booking dialog"
            style={StyleSheet.absoluteFill}
            onPress={closeModal}
          />
          <View style={styles.modalWindow}>
            <View style={styles.dialogueTitle}>
              <Text style={styles.dialogueTitleText}>Add Shitappointment</Text>
            </View>
            <View style={styles.dialogueBtnsView}>
              <Pressable
                style={styles.dialogueBtns}
                disabled={saving || open2}
                onPress={() => setOpen1(true)}>
                <Text style={styles.dialogueBtnsText}>
                  {renderDate(begin, 'Begin')}
                </Text>
              </Pressable>
              <DatePicker
                modal={true}
                mode="datetime"
                open={open1}
                date={begin ?? new Date()}
                onConfirm={date => {
                  setOpen1(false);
                  setDateBegin(date);
                }}
                onCancel={() => {
                  setOpen1(false);
                }}
              />
            </View>
            <View style={styles.dialogueBtnsView}>
              <Pressable
                style={styles.dialogueBtns}
                disabled={saving || open1}
                onPress={() => setOpen2(true)}>
                <Text style={styles.dialogueBtnsText}>
                  {renderDate(end, 'End')}
                </Text>
              </Pressable>
              <DatePicker
                modal={true}
                mode="datetime"
                open={open2}
                date={end ?? begin ?? new Date()}
                onConfirm={date => {
                  setOpen2(false);
                  setDateEnd(date);
                }}
                onCancel={() => {
                  setOpen2(false);
                }}
              />
            </View>
            <View style={styles.dialogueBtnsView}>
              <Pressable
                style={styles.confirmBtn}
                disabled={saving || open1 || open2}
                onPress={confirmBooking}>
                <Text style={styles.confirmBtnText}>
                  {saving ? 'Saving…' : 'Confirm'}
                </Text>
              </Pressable>
            </View>
            {saveError ? (
              <Text accessibilityRole="alert" style={styles.saveError}>
                {saveError}
              </Text>
            ) : null}
          </View>
        </View>
      </Modal>
      <View style={styles.addShitBtnView}>
        <Pressable
          style={styles.addShitBtn}
          onPress={() => {
            setModalVisible(true);
            setDateBegin(undefined);
            setDateEnd(undefined);
            setSaveError('');
          }}>
          <Text style={styles.addShitBtnText}>+</Text>
        </Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  addShitBtnView: {
    position: 'absolute',
    bottom: 45,
    right: 45,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addShitBtn: {
    backgroundColor: '#fef7ff',
    borderRadius: 1000,
    width: 80,
    height: 80,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addShitBtnText: {
    fontSize: 40,
    fontWeight: 'bold',
    color: '#845ec2',
    lineHeight: 48,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(155, 137, 179, .7)',
  },
  modalWindow: {
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#fef7ff',
    width: '70%',
    maxWidth: 480,
    borderRadius: 25,
    padding: 15,
  },
  button: {
    borderRadius: 20,
    padding: 10,
    elevation: 2,
  },
  saveError: {
    color: '#9b2020',
    marginTop: 8,
  },
  dialogueTitle: {
    marginBottom: 8,
  },
  dialogueTitleText: {
    fontSize: 21,
    fontWeight: 'bold',
    color: 'black',
  },
  dialogueBtnsView: {
    marginVertical: 6,
    width: '90%',
    alignItems: 'center',
  },
  dialogueBtns: {
    borderRadius: 50,
    borderColor: '#845ec2',
    borderWidth: 2,
    paddingVertical: 4,
    paddingHorizontal: 10,
    width: '100%',
    alignItems: 'center',
  },
  confirmBtn: {
    borderRadius: 50,
    backgroundColor: '#845ec2',
    paddingVertical: 4,
    paddingHorizontal: 10,
    width: '100%',
    alignItems: 'center',
  },
  confirmBtnText: {
    fontSize: 17,
    color: '#fef7ff',
    fontWeight: 'bold',
  },
  dialogueBtnsText: {
    fontSize: 17,
    color: '#845ec2',
    fontWeight: 'bold',
  },
});
export default AddShitBtnComponent;
