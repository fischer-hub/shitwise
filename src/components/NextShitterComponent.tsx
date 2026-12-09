import React, {useEffect, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {format} from 'date-fns';
import {Booking, nextBooking} from '../bookings';

const NextShitterComponent = ({
  bookings,
  loading,
}: {
  bookings: Booking[];
  loading: boolean;
}) => {
  const [, setClock] = useState(0);
  const next = nextBooking(bookings);
  const start = next?.dateBegin.getTime();

  useEffect(() => {
    if (start === undefined) {
      return;
    }
    const timer = setTimeout(
      () => setClock(tick => tick + 1),
      Math.min(Math.max(1, start - Date.now() + 1), 2_147_483_647),
    );
    return () => clearTimeout(timer);
  });

  return (
    <View style={styles.wrapper}>
      <View style={styles.nextShitterContainer}>
        <Text
          style={styles.nextShitterFont1}
          adjustsFontSizeToFit
          numberOfLines={1}>
          {next
            ? `Next shitter is: ${next.name}!`
            : loading
            ? 'Loading bookings…'
            : 'No upcoming bookings.'}
        </Text>
        {next ? (
          <>
            <Text style={styles.nextShitterFont2}>
              Shit reserved for {format(next.dateBegin, 'dd.MM.yyyy HH:mm')}!
            </Text>
            <View style={styles.cancelBtnContainer}>
              <Pressable
                style={styles.cancelShitappointmentBtn}
                onPress={() => {}}>
                <Text style={styles.cancelShitappointmentBtnText}>
                  Cancel Shittapointment
                </Text>
              </Pressable>
            </View>
          </>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    flex: 1,
    backgroundColor: '#fef7ff',
  },
  cancelShitappointmentBtn: {
    fontWeight: 'bold',
    backgroundColor: '#845ec2',
    fontSize: 20,
    borderRadius: 20,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  cancelBtnContainer: {
    flex: 1,
    alignItems: 'flex-start',
    alignSelf: 'flex-start',
    justifyContent: 'flex-end',
  },
  nextShitterFont1: {
    fontWeight: 'bold',
    color: 'black',
    fontSize: 30,
  },
  nextShitterFont2: {
    fontSize: 20,
    color: 'black',
  },
  nextShitterContainer: {
    backgroundColor: '#fef7ff',
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-start',
    marginHorizontal: 15,
    marginTop: 30,
    marginBottom: 40,
    borderRadius: 30,
    padding: 20,
    borderColor: '#9b89b3',
    borderWidth: 2,
  },
  cancelShitappointmentBtnText: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: 'bold',
    letterSpacing: 0.25,
    color: '#fef7ff',
  },
  cancelShitappointmentBtnIcon: {
    fontSize: 19,
    color: '#845ec2',
    marginRight: 10,
  },
});

export default NextShitterComponent;
