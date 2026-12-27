pipeline:
	docker compose up --wait -d
	npx prettier --check .
	npm run typecheck
	npx eslint .
	npm run test:unit
	npm run test:acceptance
