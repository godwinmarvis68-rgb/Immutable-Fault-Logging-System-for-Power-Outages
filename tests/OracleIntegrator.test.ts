// OracleIntegrator.test.ts

import { describe, it, expect, beforeEach } from "vitest";
import { buffCV, uintCV, stringAsciiCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 300;
const ERR_ORACLE_NOT_REGISTERED = 301;
const ERR_INVALID_SIGNATURE = 302;
const ERR_INVALID_PAYLOAD = 303;
const ERR_FAULT_ALREADY_LOGGED = 304;
const ERR_INVALID_TIMESTAMP = 305;
const ERR_SIGNATURE_EXPIRED = 306;

interface Oracle {
  oracleId: number;
  name: string;
  publicKey: Buffer;
  registeredAt: number;
  isActive: boolean;
}

interface OracleSignature {
  faultId: number;
  oracle: string;
  signature: Buffer;
  signedAt: number;
}

interface Result<T> {
  ok: boolean;
  value: T | number;
}

class MockFaultLogger {
  faults: Map<number, any> = new Map();
  nextId = 1;

  logFault(
    locationHash: string,
    cause: string,
    affectedUsers: number,
    sensorDataHash: string
  ): Result<number> {
    const id = this.nextId++;
    this.faults.set(id, { locationHash, cause, affectedUsers, sensorDataHash });
    return { ok: true, value: id };
  }
}

class OracleIntegratorMock {
  state: {
    oracleNonce: number;
    faultLoggerPrincipal: string;
    registeredOracles: Map<string, Oracle>;
    oracleById: Map<number, string>;
    oracleSignatures: Map<string, OracleSignature>;
  } = {
    oracleNonce: 0,
    faultLoggerPrincipal: "ST_FAULT_LOGGER",
    registeredOracles: new Map(),
    oracleById: new Map(),
    oracleSignatures: new Map(),
  };
  blockHeight: number = 500;
  caller: string = "ST1ORACLE";
  owner: string = "ST1OWNER";
  faultLogger: MockFaultLogger;

  constructor() {
    this.faultLogger = new MockFaultLogger();
    this.reset();
  }

  reset() {
    this.state = {
      oracleNonce: 0,
      faultLoggerPrincipal: "ST_FAULT_LOGGER",
      registeredOracles: new Map(),
      oracleById: new Map(),
      oracleSignatures: new Map(),
    };
    this.blockHeight = 500;
    this.caller = "ST1ORACLE";
    this.faultLogger = new MockFaultLogger();
  }

  registerOracle(name: string, publicKey: Buffer): Result<number> {
    if (this.state.registeredOracles.has(this.caller))
      return { ok: false, value: ERR_ORACLE_NOT_REGISTERED };
    if (!name || name.length === 0)
      return { ok: false, value: ERR_INVALID_PAYLOAD };
    if (publicKey.length !== 33)
      return { ok: false, value: ERR_INVALID_PAYLOAD };

    const oracleId = this.state.oracleNonce + 1;
    const oracle: Oracle = {
      oracleId,
      name,
      publicKey,
      registeredAt: this.blockHeight,
      isActive: true,
    };

    this.state.registeredOracles.set(this.caller, oracle);
    this.state.oracleById.set(oracleId, this.caller);
    this.state.oracleNonce = oracleId;
    return { ok: true, value: oracleId };
  }

  deactivateOracle(oracle: string): Result<boolean> {
    if (this.caller !== this.owner)
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    const data = this.state.registeredOracles.get(oracle);
    if (!data) return { ok: false, value: ERR_ORACLE_NOT_REGISTERED };

    this.state.registeredOracles.set(oracle, { ...data, isActive: false });
    return { ok: true, value: true };
  }

  setFaultLogger(logger: string): Result<boolean> {
    if (this.caller !== this.owner)
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    this.state.faultLoggerPrincipal = logger;
    return { ok: true, value: true };
  }

  submitFaultPayload(
    locationHash: string,
    cause: string,
    affectedUsers: number,
    sensorDataHash: string,
    timestamp: number,
    signature: Buffer
  ): Result<number> {
    const oracleData = this.state.registeredOracles.get(this.caller);
    if (!oracleData || !oracleData.isActive)
      return { ok: false, value: ERR_ORACLE_NOT_REGISTERED };
    if (signature.length !== 65)
      return { ok: false, value: ERR_INVALID_SIGNATURE };
    if (Math.abs(this.blockHeight - timestamp) > 100)
      return { ok: false, value: ERR_SIGNATURE_EXPIRED };
    if (timestamp > this.blockHeight + 100)
      return { ok: false, value: ERR_INVALID_TIMESTAMP };

    const payload = Buffer.concat([
      Buffer.from(locationHash),
      Buffer.from(cause),
      uintCV(affectedUsers).data,
      Buffer.from(sensorDataHash),
      uintCV(timestamp).data,
    ]);
    const payloadHash = Buffer.from(
      require("crypto").createHash("sha256").update(payload).digest()
    );

    let recovered;
    try {
      recovered = require("secp256k1").ecdsaRecover(
        signature.slice(0, 64),
        signature[64],
        payloadHash
      );
    } catch {
      return { ok: false, value: ERR_INVALID_SIGNATURE };
    }
    if (!recovered.equals(oracleData.publicKey))
      return { ok: false, value: ERR_INVALID_SIGNATURE };

    const logResult = this.faultLogger.logFault(
      locationHash,
      cause,
      affectedUsers,
      sensorDataHash
    );
    if (!logResult.ok) return logResult;

    const sigKey = `${logResult.value}-${this.caller}`;
    this.state.oracleSignatures.set(sigKey, {
      faultId: logResult.value as number,
      oracle: this.caller,
      signature,
      signedAt: this.blockHeight,
    });

    return { ok: true, value: logResult.value as number };
  }

  getOracle(oracle: string): Oracle | null {
    return this.state.registeredOracles.get(oracle) || null;
  }

  isOracleActive(oracle: string): boolean {
    const o = this.state.registeredOracles.get(oracle);
    return !!o?.isActive;
  }

  getTotalOracles(): number {
    return this.state.oracleNonce;
  }
}

describe("OracleIntegrator", () => {
  let contract: OracleIntegratorMock;

  beforeEach(() => {
    contract = new OracleIntegratorMock();
    contract.reset();
  });

  it("registers oracle successfully", () => {
    const pubKey = Buffer.from("02".repeat(33), "hex");
    const result = contract.registerOracle("WeatherOracle", pubKey);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(1);
    const oracle = contract.getOracle("ST1ORACLE");
    expect(oracle?.name).toBe("WeatherOracle");
    expect(oracle?.isActive).toBe(true);
  });

  it("rejects duplicate registration", () => {
    const pubKey = Buffer.from("02".repeat(33), "hex");
    contract.registerOracle("Oracle", pubKey);
    const result = contract.registerOracle("Oracle2", pubKey);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ORACLE_NOT_REGISTERED);
  });

  it("deactivates oracle by owner", () => {
    const pubKey = Buffer.from("02".repeat(33), "hex");
    contract.registerOracle("Oracle", pubKey);
    contract.caller = contract.owner;
    const result = contract.deactivateOracle("ST1ORACLE");
    expect(result.ok).toBe(true);
    expect(contract.isOracleActive("ST1ORACLE")).toBe(false);
  });

  it("sets fault logger principal", () => {
    contract.caller = contract.owner;
    const result = contract.setFaultLogger("ST_NEW_LOGGER");
    expect(result.ok).toBe(true);
    expect(contract.state.faultLoggerPrincipal).toBe("ST_NEW_LOGGER");
  });

  it("rejects expired timestamp", () => {
    const pubKey = Buffer.from("02".repeat(33), "hex");
    contract.registerOracle("Oracle", pubKey);
    contract.blockHeight = 1000;
    const result = contract.submitFaultPayload(
      "loc",
      "cause",
      1,
      "hash",
      800,
      Buffer.from("00".repeat(65), "hex")
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_SIGNATURE_EXPIRED);
  });

  it("rejects inactive oracle", () => {
    const pubKey = Buffer.from("02".repeat(33), "hex");
    contract.registerOracle("Oracle", pubKey);
    contract.caller = contract.owner;
    contract.deactivateOracle("ST1ORACLE");
    contract.caller = "ST1ORACLE";
    const result = contract.submitFaultPayload(
      "loc",
      "cause",
      1,
      "hash",
      contract.blockHeight,
      Buffer.from("00".repeat(65), "hex")
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ORACLE_NOT_REGISTERED);
  });

  it("counts total oracles", () => {
    contract.caller = "ST1";
    contract.registerOracle("O1", Buffer.from("02".repeat(33), "hex"));
    contract.caller = "ST2";
    contract.registerOracle("O2", Buffer.from("03".repeat(33), "hex"));
    expect(contract.getTotalOracles()).toBe(2);
  });

  it("handles non-existent oracle gracefully", () => {
    expect(contract.getOracle("ST999")).toBeNull();
  });
});
