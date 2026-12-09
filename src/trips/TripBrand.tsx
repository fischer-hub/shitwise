import React from 'react';
import wordmark from '../../res/img/status_bar_title.png';

export default function TripBrand() {
  return (
    <h1 className="trip-brand">
      <img
        className="trip-brand-icon"
        src="./icon-192.png"
        width={32}
        height={32}
        alt=""
      />
      <span className="trip-wordmark">
        <img src={wordmark} width={161} height={88} alt="Shitwise" />
      </span>
    </h1>
  );
}
