"""Builds the "Send to Alfred" iPhone shortcut as an unsigned plist.

    python3 shortcuts/build-send-to-alfred.py [--host https://app.alfred.designtechie.com] [--out FILE] [--saved-link TEXT]

The host defaults to staging. Sign the result on a Mac with:

    shortcuts sign --mode anyone --input FILE --output "public/Send to Alfred.shortcut"

The file name is the name the shortcut imports as.

It keeps its link inside itself, never in a file: an iPhone with iCloud Drive off has no Shortcuts folder,
and Get File and Save File both stop there with "The selected location doesn't exist". On import it asks
for one thing, "Paste your Alfred key": Alfred's Copy my key copies
`alfred-link:{"key":"alf_…","pass":"…","account":"…"}` (lib/bank/shortcut-link.ts), and the answer becomes
the text of its first action. Adding it again with a new paste is how it is linked again.

Alfred's "Link to my account" runs it with `alfred-link` as input. Then it sends the empty ping with the
x-alfred-link header, so Alfred sees the key arrive, says whether that worked, and stops. Alfred runs it
through x-callback-url, so Shortcuts itself goes back to the page that asked.

Every request also carries x-alfred-account (from the paste) and x-alfred-shortcut, so a key Alfred no
longer knows can still be put down to the right person.

A Message automation runs it with the text as input. Then, with the key and pass it was given
(stopping quietly without them), it:
  1. sends an empty ping and stops when there is no input, so Settings can
     show that the automation fired;
  2. stops on a one-time code, verification code, PIN or password;
  3. stops unless a payment phrase has its own amount attached;
     (on 2 and 3 it first tells Alfred only that it skipped one and why, with no text, so setup
     and Settings can see the automation runs;)
  4. cuts long numbers to their last four digits;
  5. posts {text, receivedAt} as JSON.
The patterns come from shortcuts/sms-filter.json (`npm run shortcut:filter`),
the same table the server checks with.
"""

import argparse
import json
import plistlib
import uuid
from pathlib import Path

STAGING = "https://alfred-staging.designtechie.com"
OBJ = "￼"
FILTER = json.loads((Path(__file__).parent / "sms-filter.json").read_text())
LINK_MARKER = "alfred-link:"
PASTE_QUESTION = "Paste your Alfred key"
LINKED = ("Linked to Alfred", "Go back to Alfred to finish.")
NOT_LINKED = ("Couldn’t link", "Go back to Alfred and try again.")
NOT_PASTED = ("Not linked yet", "Add Send to Alfred again from Alfred, and paste when it asks.")
KEY_PATTERN = "^alf_[A-Za-z0-9_-]{20,64}$"
# Sent on every request, so Alfred can tell this shortcut from older copies (lib/bank/ingest-keys.ts).
VERSION = "3"


def uid() -> str:
    return str(uuid.uuid4()).upper()


def text(value: str) -> dict:
    return {"Value": {"string": value, "attachmentsByRange": {}}, "WFSerializationType": "WFTextTokenString"}


def output(action_uuid: str, name: str) -> dict:
    return {"OutputName": name, "OutputUUID": action_uuid, "Type": "ActionOutput"}


def tokens(*parts: str | dict) -> dict:
    """A text field of fixed text and variables, in order."""
    string, ranges = "", {}
    for part in parts:
        if isinstance(part, str):
            string += part
        else:
            ranges[f"{{{len(string)}, 1}}"] = part
            string += OBJ
    return {"Value": {"string": string, "attachmentsByRange": ranges}, "WFSerializationType": "WFTextTokenString"}


def token(attachment: dict, before: str = "") -> dict:
    """A text field holding one variable, optionally after fixed text."""
    return tokens(before, attachment)


def variable(attachment: dict) -> dict:
    return {"Type": "Variable", "Variable": {"Value": attachment, "WFSerializationType": "WFTextTokenAttachment"}}


def attachment(value: dict) -> dict:
    return {"Value": value, "WFSerializationType": "WFTextTokenAttachment"}


def action(identifier: str, **params) -> dict:
    return {"WFWorkflowActionIdentifier": f"is.workflow.actions.{identifier}", "WFWorkflowActionParameters": params}


def if_value(group: str, value: dict, present: bool) -> dict:
    # 100: has any value. 101: does not have any value.
    return action("conditional", UUID=uid(), GroupingIdentifier=group, WFControlFlowMode=0, WFCondition=100 if present else 101, WFInput=variable(value))


def otherwise(group: str) -> dict:
    return action("conditional", UUID=uid(), GroupingIdentifier=group, WFControlFlowMode=1)


def end_if(group: str) -> dict:
    return action("conditional", UUID=uid(), GroupingIdentifier=group, WFControlFlowMode=2)


def stop_unless(value: dict) -> list[dict]:
    group = uid()
    return [if_value(group, value, False), action("exit"), end_if(group)]


def match(match_id: str, pattern: str, source: dict, case_sensitive: bool = False) -> dict:
    return action("text.match", UUID=match_id, WFMatchTextPattern=pattern, WFMatchTextCaseSensitive=case_sensitive, text=token(source))


def dictionary(dict_id: str, source: dict) -> dict:
    return action("detect.dictionary", UUID=dict_id, WFInput=attachment(source))


def value_for(value_id: str, dict_id: str, key: str) -> dict:
    return action("getvalueforkey", UUID=value_id, WFGetDictionaryValueType="Value", WFDictionaryKey=key, WFInput=attachment(output(dict_id, "Dictionary")))


def post(host: str, key: dict, pass_: dict, account: dict, body: dict | None = None, link: bool = False, post_id: str | None = None, skipped: str | None = None) -> dict:
    headers = [
        {"WFItemType": 0, "WFKey": text("Authorization"), "WFValue": token(key, "Bearer ")},
        {"WFItemType": 0, "WFKey": text("x-vercel-protection-bypass"), "WFValue": token(pass_)},
        # Whose phone this is (a hash, never the id): a key Alfred turns away can still be put down to them.
        {"WFItemType": 0, "WFKey": text("x-alfred-account"), "WFValue": token(account)},
        {"WFItemType": 0, "WFKey": text("x-alfred-shortcut"), "WFValue": text(VERSION)},
    ]
    if link:
        headers.append({"WFItemType": 0, "WFKey": text("x-alfred-link"), "WFValue": text("1")})
    if skipped:
        # The text stayed on the phone; only why goes to Alfred, so it knows the automation ran.
        headers.append({"WFItemType": 0, "WFKey": text("x-alfred-skipped"), "WFValue": text(skipped)})
    params = {
        "UUID": post_id or uid(),
        "WFURL": f"{host}/api/ingest/sms",
        "WFHTTPMethod": "POST",
        "ShowHeaders": True,
        "WFHTTPHeaders": {"Value": {"WFDictionaryFieldValueItems": headers}, "WFSerializationType": "WFDictionaryFieldValue"},
    }
    if body is not None:
        params["WFHTTPBodyType"] = "JSON"
        params["WFJSONValues"] = {"Value": {"WFDictionaryFieldValueItems": [
            {"WFItemType": 0, "WFKey": text(name), "WFValue": token(value)} for name, value in body.items()
        ]}, "WFSerializationType": "WFDictionaryFieldValue"}
    return action("downloadurl", **params)


def say_if_linked(post_id: str) -> list[dict]:
    """Alfred answers the link with {"outcome": "linked"}. Read the reply as text, so it works however Shortcuts parses it."""
    linked_id, linked = uid(), uid()
    return [
        match(linked_id, r"\blinked\b", output(post_id, "Contents of URL"), case_sensitive=True),
        if_value(linked, output(linked_id, "Matches"), True),
        alert(*LINKED),
        otherwise(linked),
        alert(*NOT_LINKED),
        end_if(linked),
    ]


def alert(title: str, message: str) -> dict:
    return action("alert", UUID=uid(), WFAlertActionTitle=title, WFAlertActionMessage=message, WFAlertActionCancelButtonShown=False)


def build(host: str, saved_link: str | None = None) -> dict:
    """saved_link: the paste, built in instead of asked on import. Only the check on a Mac uses it."""
    host = host.rstrip("/")
    saved_id, input_id, json_id, dict_id, key_id, pass_id, key_ok = uid(), uid(), uid(), uid(), uid(), uid(), uid()
    account_id = uid()
    credential_id, payment_id, masked_id, date_id, link_id, post_id = uid(), uid(), uid(), uid(), uid(), uid()
    has_text, has_input, is_credential, no_payment, unlinked, asked_link, linking = uid(), uid(), uid(), uid(), uid(), uid(), uid()
    message = output(input_id, "Text")
    key, pass_ = output(key_id, "Dictionary Value"), output(pass_id, "Dictionary Value")
    account = output(account_id, "Dictionary Value")
    is_link = lambda match_id: match(match_id, f"^{LINK_MARKER.rstrip(':')}", message, case_sensitive=True)

    actions = [
        # What Alfred copied, pasted on import. Always action 0: the import question points at it.
        action("gettext", UUID=saved_id, WFTextActionText=text(saved_link or "")),
        # The message iOS passed in, or "alfred-link" from Link to my account, as text.
        action("gettext", UUID=input_id, WFTextActionText=token({"Type": "ExtensionInput"})),
        action(
            "text.replace",
            UUID=json_id,
            WFInput=token(output(saved_id, "Text")),
            WFReplaceTextRegularExpression=True,
            WFReplaceTextCaseSensitive=True,
            WFReplaceTextFind=f"^\\s*{LINK_MARKER}",
            WFReplaceTextReplace="",
        ),
        dictionary(dict_id, output(json_id, "Updated Text")),
        value_for(key_id, dict_id, "key"),
        value_for(pass_id, dict_id, "pass"),
        value_for(account_id, dict_id, "account"),
        match(key_ok, KEY_PATTERN, key),
        # No key: a message stops quietly; Link to my account says to add it again.
        if_value(unlinked, output(key_ok, "Matches"), False),
        is_link(link_id),
        if_value(asked_link, output(link_id, "Matches"), True),
        alert(*NOT_PASTED),
        end_if(asked_link),
        action("exit"),
        end_if(unlinked),
        # Link to my account: tell Alfred the key arrived, say whether it worked.
        is_link(link_id := uid()),
        if_value(linking, output(link_id, "Matches"), True),
        post(host, key, pass_, account, link=True, post_id=post_id),
        *say_if_linked(post_id),
        # No Open URL: from Safari, x-callback-url goes back after the alert; the Home Screen app can't be opened by URL.
        action("exit"),
        end_if(linking),
        # An empty Text still "has any value", so look for a character instead.
        match(has_text, r"\S", message),
        if_value(has_input, output(has_text, "Matches"), True),
        match(credential_id, FILTER["credential"], message),
        if_value(is_credential, output(credential_id, "Matches"), True),
        post(host, key, pass_, account, skipped="credential"),
        action("exit"),
        end_if(is_credential),
        match(payment_id, FILTER["payment"], message),
        if_value(no_payment, output(payment_id, "Matches"), False),
        post(host, key, pass_, account, skipped="not_payment"),
        action("exit"),
        end_if(no_payment),
        action(
            "text.replace",
            UUID=masked_id,
            WFInput=token(message),
            WFReplaceTextRegularExpression=True,
            WFReplaceTextCaseSensitive=False,
            WFReplaceTextFind=FILTER["mask"]["pattern"],
            WFReplaceTextReplace=FILTER["mask"]["replacement"],
        ),
        action("format.date", UUID=date_id, WFDateFormatStyle="ISO 8601", WFISO8601IncludeTime=True, WFDate=token({"Type": "CurrentDate"})),
        post(host, key, pass_, account, {"text": output(masked_id, "Updated Text"), "receivedAt": output(date_id, "Formatted Date")}),
        otherwise(has_input),
        post(host, key, pass_, account),
        end_if(has_input),
    ]

    return {
        "WFWorkflowActions": actions,
        "WFWorkflowClientVersion": "2700.0.4",
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowMinimumClientVersionString": "900",
        "WFWorkflowHasOutputFallback": False,
        "WFWorkflowHasShortcutInputVariables": True,
        # Run as an action with no input: carry on (the empty ping), never "Ask for text".
        "WFWorkflowNoInputBehavior": {"Name": "WFWorkflowNoInputBehaviorDoNothing", "Parameters": {}},
        "WFWorkflowIcon": {"WFWorkflowIconGlyphNumber": 59412, "WFWorkflowIconStartColor": 4292093695},
        # The one thing asked on import: what Alfred copied, which becomes action 0's text.
        "WFWorkflowImportQuestions": [] if saved_link is not None else [
            {"ActionIndex": 0, "Category": "Parameter", "DefaultValue": "", "ParameterKey": "WFTextActionText", "Text": PASTE_QUESTION},
        ],
        "WFWorkflowInputContentItemClasses": ["WFStringContentItem", "WFRichTextContentItem", "WFGenericFileContentItem"],
        "WFWorkflowOutputContentItemClasses": [],
        "WFWorkflowTypes": ["ActionExtension"],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--host", default=STAGING, help="Alfred's address; the endpoint is <host>/api/ingest/sms")
    parser.add_argument("--out", default="Send to Alfred.unsigned.shortcut")
    parser.add_argument("--saved-link", default=None, help="build the paste in instead of asking on import; only the check uses it")
    args = parser.parse_args()
    with open(args.out, "wb") as handle:
        plistlib.dump(build(args.host, args.saved_link), handle, fmt=plistlib.FMT_XML)
