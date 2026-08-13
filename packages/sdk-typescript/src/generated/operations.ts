// Generated from openapi/public-api-v1.json. Do not edit manually.
export const publicApiOperations = [
  {
    "method": "GET",
    "operationId": "listStations",
    "path": "/v1/public/stations"
  },
  {
    "method": "GET",
    "operationId": "getStation",
    "path": "/v1/public/stations/{id}"
  },
  {
    "method": "GET",
    "operationId": "listConnectors",
    "path": "/v1/public/connectors"
  },
  {
    "method": "GET",
    "operationId": "listChargingSessions",
    "path": "/v1/public/charging-sessions"
  },
  {
    "method": "GET",
    "operationId": "getChargingSession",
    "path": "/v1/public/charging-sessions/{id}"
  },
  {
    "method": "GET",
    "operationId": "listPayments",
    "path": "/v1/public/payments"
  },
  {
    "method": "POST",
    "operationId": "createRemoteCommand",
    "path": "/v1/public/remote-commands"
  }
] as const;
