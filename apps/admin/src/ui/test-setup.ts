import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

// Like the dashboard's: only catches hangs on a busy CI runner.
configure({ asyncUtilTimeout: 10_000 });
afterEach(() => cleanup());
