import { beforeEach, describe, expect, it, vi } from "vitest"

import type * as HubSpotModule from "@/lib/hubspot"

// `@/lib/hubspot` is server-only; stub the guard so it can load under vitest.
vi.mock("server-only", () => ({}))
vi.mock("@/lib/env-vars", () => ({ getEnvVar: () => {} }))

const submitHubSpotForm = vi.fn()
vi.mock("@/lib/hubspot", async (importOriginal) => ({
  ...(await importOriginal<typeof HubSpotModule>()),
  submitHubSpotForm: (...args: unknown[]) => submitHubSpotForm(...args),
}))

const verifyRecaptcha = vi.fn()
vi.mock("@/lib/recaptcha", () => ({
  verifyRecaptcha: (...args: unknown[]) => verifyRecaptcha(...args),
}))

const { HubSpotSubmissionError } = await import("@/lib/hubspot")
const { POST } = await import("@/app/api/hubspot/submit/route")

const post = (body: unknown) =>
  POST(
    new Request("https://www.example.test/api/hubspot/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    })
  )

const validBody = (overrides: Record<string, unknown> = {}) => ({
  formId: "form-123",
  portalId: "portal-456",
  fields: { email: "jane@example.test", firstname: "Jane" },
  ...overrides,
})

/** The fields the route forwarded to HubSpot on its last call. */
const forwardedFieldNames = () =>
  (
    submitHubSpotForm.mock.lastCall?.[0] as {
      fields: { name: string }[]
    }
  ).fields.map((field) => field.name)

/** Makes HubSpot reject the next submission with the given errors. */
const rejectWith = (errors: { errorType: string; message: string }[]) => {
  submitHubSpotForm.mockRejectedValue(new HubSpotSubmissionError(400, errors))
}

describe("POST /api/hubspot/submit", () => {
  beforeEach(() => {
    submitHubSpotForm.mockReset().mockResolvedValue({ inlineMessage: "Thanks" })
    verifyRecaptcha.mockReset().mockResolvedValue(true)
    vi.spyOn(console, "error").mockImplementation(() => {})
  })

  describe("rejects", () => {
    it("with 400 when the body is not JSON", async () => {
      const response = await post("not-json{")

      expect(response.status).toBe(400)
      expect(submitHubSpotForm).not.toHaveBeenCalled()
    })

    it("with 400 when formId is missing", async () => {
      const response = await post(validBody({ formId: undefined }))

      expect(response.status).toBe(400)
      expect(submitHubSpotForm).not.toHaveBeenCalled()
    })

    it("with 400 when portalId is missing", async () => {
      const response = await post(validBody({ portalId: "" }))

      expect(response.status).toBe(400)
      expect(submitHubSpotForm).not.toHaveBeenCalled()
    })

    it("with 403 when reCAPTCHA fails, without contacting HubSpot", async () => {
      verifyRecaptcha.mockResolvedValue(false)

      const response = await post(validBody({ recaptchaToken: "bot-token" }))

      expect(response.status).toBe(403)
      expect(verifyRecaptcha).toHaveBeenCalledWith("bot-token")
      expect(submitHubSpotForm).not.toHaveBeenCalled()
    })
  })

  describe("submits", () => {
    it("the form to HubSpot as contact fields and returns its response", async () => {
      const legalConsentOptions = { consent: { consentToProcess: true } }

      const response = await post(validBody({ legalConsentOptions }))

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ inlineMessage: "Thanks" })
      expect(submitHubSpotForm).toHaveBeenCalledWith({
        portalId: "portal-456",
        formId: "form-123",
        fields: [
          { name: "email", value: "jane@example.test", objectTypeId: "0-1" },
          { name: "firstname", value: "Jane", objectTypeId: "0-1" },
        ],
        legalConsentOptions,
      })
    })

    it("without verifying reCAPTCHA when no token is sent", async () => {
      const response = await post(validBody())

      expect(response.status).toBe(200)
      expect(verifyRecaptcha).not.toHaveBeenCalled()
    })

    it("after a passing reCAPTCHA check", async () => {
      const response = await post(validBody({ recaptchaToken: "human-token" }))

      expect(response.status).toBe(200)
      expect(verifyRecaptcha).toHaveBeenCalledWith("human-token")
      expect(submitHubSpotForm).toHaveBeenCalledOnce()
    })

    it("without the consent checkbox fields", async () => {
      await post(
        validBody({
          fields: {
            email: "jane@example.test",
            consent_communications_0: true,
            consent_communications_1: false,
            consentToProcess: true,
          },
        })
      )

      expect(forwardedFieldNames()).toEqual(["email"])
    })
  })

  describe("when HubSpot rejects the submission", () => {
    it("returns 400 with the HubSpot errors", async () => {
      rejectWith([{ errorType: "INVALID_EMAIL", message: "Email is invalid" }])

      const response = await post(validBody())

      expect(response.status).toBe(400)
      expect((await response.json()).errors).toEqual([
        { code: "INVALID_EMAIL", message: "Email is invalid", field: "email" },
      ])
    })

    it("maps a blocked email to the email field", async () => {
      rejectWith([{ errorType: "BLOCKED_EMAIL", message: "Not allowed" }])

      const response = await post(validBody())

      expect((await response.json()).errors[0].field).toBe("email")
    })

    it("maps an error to the field named in its path", async () => {
      rejectWith([
        {
          errorType: "REQUIRED_FIELD",
          message: "fields.firstname.value: Required",
        },
      ])

      const response = await post(validBody())

      expect((await response.json()).errors[0].field).toBe("firstname")
    })

    it("maps an error to the field quoted in its message", async () => {
      rejectWith([
        {
          errorType: "INVALID_VALUE",
          message: "Value for 'firstname' is too long",
        },
      ])

      const response = await post(validBody())

      expect((await response.json()).errors[0].field).toBe("firstname")
    })

    it("leaves the field empty when the error names no submitted field", async () => {
      rejectWith([
        { errorType: "INVALID_VALUE", message: "fields.company.value: Bad" },
      ])

      const response = await post(validBody())

      expect((await response.json()).errors[0].field).toBeUndefined()
    })

    it("returns a generic 500 when HubSpot gives no error details", async () => {
      rejectWith([])

      const response = await post(validBody())

      expect(response.status).toBe(500)
      expect((await response.json()).errors).toBeUndefined()
    })
  })

  it("returns a generic 500 on an unexpected failure", async () => {
    submitHubSpotForm.mockRejectedValue(new Error("network down"))

    const response = await post(validBody())

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({
      error: "Form submission failed. Please try again.",
    })
  })
})
