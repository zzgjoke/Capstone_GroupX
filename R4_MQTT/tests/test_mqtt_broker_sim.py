# -*- coding: utf-8 -*-
"""Embedded MQTT broker + simulator pure logic; the broker test binds an
ephemeral loopback port and never touches the default 1883 port."""
import random
import unittest

import mqtt_broker
import mqtt_simulator


class TopicMatchTests(unittest.TestCase):
    def test_wildcards(self):
        self.assertTrue(mqtt_broker.topic_matches("twin/shop/sensors/+", "twin/shop/sensors/S-CNC-02-V"))
        self.assertFalse(mqtt_broker.topic_matches("twin/shop/sensors/+", "twin/shop/sensors/a/b"))
        self.assertTrue(mqtt_broker.topic_matches("twin/shop/#", "twin/shop/sensors/x"))
        self.assertTrue(mqtt_broker.topic_matches("twin/shop/#", "twin/shop"))
        self.assertTrue(mqtt_broker.topic_matches("twin/shop/sim/status", "twin/shop/sim/status"))
        self.assertFalse(mqtt_broker.topic_matches("twin/shop/sim/status", "twin/shop/sim/other"))


class SimulatorTests(unittest.TestCase):
    def _sensor(self, metric):
        return {"id": "S-CNC-02-V" if metric == "vibration" else "S-CNC-02-T",
                "target_id": "CNC-02", "metric": metric, "unit": "x", "alarm_high": 4.5}

    def test_sampling_is_deterministic_for_a_seed(self):
        fault = {"device": "CNC-02", "start": 4, "cycles": 9, "metrics": {"vibration", "temperature"}}
        a = mqtt_simulator.sample_sensor(self._sensor("vibration"), 5, random.Random(42), fault)
        b = mqtt_simulator.sample_sensor(self._sensor("vibration"), 5, random.Random(42), fault)
        self.assertEqual(a, b)

    def test_fault_window_and_threshold_breach(self):
        fault = {"device": "CNC-02", "start": 4, "cycles": 9, "metrics": {"vibration", "temperature"}}
        sensor = self._sensor("vibration")
        # outside the window: no injected fault
        val_before, injected_before = mqtt_simulator.sample_sensor(sensor, 2, random.Random(1), fault)
        self.assertFalse(injected_before)
        # inside the window the ramped signal clearly breaches 4.5 mm/s
        val_fault, injected = mqtt_simulator.sample_sensor(sensor, 8, random.Random(1), fault)
        self.assertTrue(injected)
        self.assertGreater(val_fault, 4.5)
        # after the window ends the injected fault stops
        _, injected_after = mqtt_simulator.sample_sensor(sensor, 13, random.Random(1), fault)
        self.assertFalse(injected_after)

    def test_temperature_fault_ramps_above_threshold(self):
        fault = {"device": "CNC-02", "start": 4, "cycles": 9, "metrics": {"temperature"}}
        sensor = self._sensor("temperature")
        value, injected = mqtt_simulator.sample_sensor(sensor, 4, random.Random(7), fault)
        self.assertTrue(injected)
        self.assertGreaterEqual(value, 74.0)


class BrokerLifecycleTests(unittest.TestCase):
    def test_broker_binds_ephemeral_port_and_stops(self):
        broker = mqtt_broker.MQTTBroker("127.0.0.1", 0).start()
        try:
            host, port = broker.address
            self.assertEqual(host, "127.0.0.1")
            self.assertGreater(port, 0)
        finally:
            broker.stop()
        self.assertIsNone(broker._server)


if __name__ == "__main__":
    unittest.main()
