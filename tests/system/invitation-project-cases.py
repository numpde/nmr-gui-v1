"""Prepare synthetic native invitation cases in the selected disposable API."""
import json
import os
import secrets
import sys
from datetime import timedelta

from django.conf import settings
from django.utils import timezone
from nmr_api.operations.user_create import UserCredentialStoragePolicy
from nmr_api.operations.user_credential_invitation import UserCredentialInvitationService
from nmr_api.operations.user_credential_issue import UserCredentialIssueCommand
from nmr_api.security.authorization.authority import ProjectRole
from nmr_api.security.default_authority_policy import current_default_authority_policy
from nmr_api.security.user_credential_identity import UserCredentialIdentity
from nmr_api.user_credential_admission_policy import UserCredentialAdmissionPolicy

try:
    from nmr_api.security.user_issuance_evidence import CreateProjectIntent, JoinProjectIntent, UserIssuanceEffect
except ImportError as exc:
    raise RuntimeError("This qualification scenario requires an API candidate with native Project invitation destinations.") from exc

policy = current_default_authority_policy()
service = UserCredentialInvitationService(
    now=timezone.now, profile=settings.NMR_API_USER_CREDENTIAL_PROFILE, using="default",
    audience=os.environ["NMR_API_CANONICAL_AUTHORITY"],
    storage_policy=UserCredentialStoragePolicy.load(),
    admission_policy=UserCredentialAdmissionPolicy.load(settings),
    invitation_policy=settings.NMR_API_INVITATION_POLICY,
)
cases = []
for name, destination in [
    ("create", CreateProjectIntent("project:user-native-create", "Native invitation Project", policy.project_analysis_kind_refs)),
    ("join", JoinProjectIntent("project:user-demo", ProjectRole.VIEWER)),
    ("revoked", JoinProjectIntent("project:user-demo", ProjectRole.VIEWER)),
]:
    identity = UserCredentialIdentity(secrets.token_bytes(32), timezone.now() + timedelta(hours=1))
    principal = f"principal:user:native-{name}"
    invitation = service.create_issuance(UserCredentialIssueCommand(
        principal_ref=principal, credential_ref=identity.credential_ref, identity=identity,
        credential_actions=policy.credential_actions, effect=UserIssuanceEffect.CREATE_ACCOUNT,
        project_destination=destination,
    ))
    if name == "revoked":
        service.cancel(invitation.invitation_id)
    cases.append({"name": name, "principal": principal, "project": destination.project_ref, "token": invitation.secret})
json.dump(cases, sys.stdout)
