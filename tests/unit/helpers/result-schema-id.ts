import {
  isResultSchemaId,
  type ResultSchemaId
} from "../../../src/api/result-schema-id";

export function testResultSchemaId(value: string): ResultSchemaId {
  if (!isResultSchemaId(value)) {
    throw new Error(`Invalid ResultSchemaId test fixture: ${value}`);
  }
  return value;
}
