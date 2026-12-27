pipeline:
	docker compose up --wait -d
	npx prettier --check .
	npx tsc --noEmit
	npx eslint .
	npm run test:unit
	npm run test:acceptance
