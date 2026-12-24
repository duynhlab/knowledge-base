---
type: diagrams
summary: "Five research views of the RFC-0035 Kafka event bus: the local-stack and Kind designs and three message sequences; nothing is deployed."
---

# RFC-0035 diagrams

RFC-0035 research views of an application event bus on Apache Kafka. Nothing
here is deployed. In the two topologies, every component and path the design
adds is dashed and labelled **reference**; solid boxes are what exists today. In
the three sequence views, every **message** belongs to the research design;
the participant boxes are dashed and labelled **reference** when the component
or table is new, and solid when it runs today. Explained in
[RFC-0035 research § Candidate design](../research.md#candidate-design-from-the-owners-answers).

[RFC index](../../README.md)

## Phase 1: Kafka on local-stack

What compose would add for the first problem, and which service writes or reads
each topic.

[![local-stack phase: producers, three Kafka nodes and their topics, consumers, one Postgres container](rfc0035-local-stack.svg)](rfc0035-local-stack.svg)

Source: [`rfc0035-local-stack.drawio`](rfc0035-local-stack.drawio) · [PNG](img/rfc0035-local-stack.png)

## Phase 2: Kafka on Kind

Where Strimzi, the Kafka cluster and its Git-declared topics and users would sit
on Kind, and which open Kind-phase question each part carries.

[![Kind phase: Flux, cert-manager, vmagent, KEDA, KafkaTopic and KafkaUser, Strimzi operators, Kafka cluster, Kafka Exporter and three services](rfc0035-kind.svg)](rfc0035-kind.svg)

Source: [`rfc0035-kind.drawio`](rfc0035-kind.drawio) · [PNG](img/rfc0035-kind.png)

## Order confirmed to notifications, end to end

The confirm pivot's `order.confirmed` event becomes the two customer
notifications, through the outbox, Kafka and a consumer group (sequence view).

[![Sequence from the ConfirmOrder transaction through the order relay and Kafka to the notification inbox rows](rfc0035-order-confirmed.svg)](rfc0035-order-confirmed.svg)

Source: [`rfc0035-order-confirmed.drawio`](rfc0035-order-confirmed.drawio) · [PNG](img/rfc0035-order-confirmed.png)

## An ordered event topic when a handler fails

In-place retry, the one-transaction failure transition, per-key blocking and
replay (sequence view).

[![Sequence of a dead-lettered event, a blocked key, a parked event and a replay](rfc0035-ordered-failure.svg)](rfc0035-ordered-failure.svg)

Source: [`rfc0035-ordered-failure.drawio`](rfc0035-ordered-failure.drawio) · [PNG](img/rfc0035-ordered-failure.png)

## A command topic when a handler fails

Tiered retry topics and the dead-letter topic on an unordered command topic,
each hop acknowledged before its offset is committed (sequence view).

[![Sequence of a command moving through two retry topics to the dead-letter topic](rfc0035-command-retry.svg)](rfc0035-command-retry.svg)

Source: [`rfc0035-command-retry.drawio`](rfc0035-command-retry.drawio) · [PNG](img/rfc0035-command-retry.png)
